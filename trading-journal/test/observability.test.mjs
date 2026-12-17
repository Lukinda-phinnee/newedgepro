import assert from "node:assert/strict";
import { test } from "node:test";

import {
  REQUEST_ID_HEADER,
  buildLogRecord,
  classifyErrorCategory,
  normalizeRequestId,
  resolveRequestId,
  sanitizeErrorForLog,
  serializeLogRecord,
} from "../src/lib/observability.mjs";
import { getRequestContext, logApiEvent, withApiRequestContext } from "../src/lib/observability-server.ts";

test("request IDs are validated or replaced with a generated safe ID", () => {
  assert.equal(REQUEST_ID_HEADER, "x-request-id");
  assert.equal(normalizeRequestId("  abcdef12-3456-7890-abcd-ef1234567890  "), "abcdef12-3456-7890-abcd-ef1234567890");
  assert.equal(normalizeRequestId("short"), null);
  assert.equal(normalizeRequestId("bad id with spaces"), null);
  assert.equal(normalizeRequestId("line\nbreak-id-123456"), null);
  assert.equal(normalizeRequestId("x".repeat(129)), null);
  assert.equal(normalizeRequestId(12345), null);

  const generated = resolveRequestId("bad id", () => "generated-request-id-0001");
  assert.equal(generated, "generated-request-id-0001");
});

test("distinct generated request IDs are produced when none is supplied", () => {
  const first = resolveRequestId(null);
  const second = resolveRequestId(undefined);
  assert.notEqual(first, second);
  assert.match(first, /^[0-9a-f-]{36}$/i);
});

test("structured log records carry identifiers and safe defaults", () => {
  const record = buildLogRecord({
    timestamp: "2026-12-15T00:00:00.000Z",
    level: "warn",
    requestId: "req-12345678",
    route: "/api/trades",
    method: "POST",
    operation: "create_trade",
    outcome: "blocked",
    status: 422,
    errorCategory: "VALIDATION_ERROR",
    tradeId: "trade-1",
    accountId: "account-1",
    durationMs: 42.6,
  });
  assert.deepEqual(record, {
    timestamp: "2026-12-15T00:00:00.000Z",
    level: "warn",
    event: "api_request",
    requestId: "req-12345678",
    route: "/api/trades",
    method: "POST",
    operation: "create_trade",
    outcome: "blocked",
    status: 422,
    errorCategory: "VALIDATION_ERROR",
    tradeId: "trade-1",
    accountId: "account-1",
    durationMs: 43,
    errorName: null,
    errorCode: null,
    errorMessage: null,
  });
  assert.equal(JSON.parse(serializeLogRecord(record)).requestId, "req-12345678");
});

test("invalid request IDs in records are dropped instead of logged raw", () => {
  const record = buildLogRecord({ requestId: "bad id with spaces", operation: "op", outcome: "x", status: 200 });
  assert.equal(record.requestId, null);
});

test("error sanitization redacts tokens, secrets and newlines", () => {
  const error = new Error("failed Authorization: Bearer abc.def.ghi api_key=gsk_1234567890abcdef password=hunter2\nnext line");
  error.code = "XX000";
  const sanitized = sanitizeErrorForLog(error);
  assert.equal(sanitized.code, "XX000");
  assert.equal(sanitized.message.includes("hunter2"), false);
  assert.equal(sanitized.message.includes("gsk_1234567890abcdef"), false);
  assert.equal(sanitized.message.includes("abc.def.ghi"), false);
  assert.equal(sanitized.message.includes("\n"), false);
  assert.ok((sanitized.message ?? "").length <= 500);

  const nonError = sanitizeErrorForLog("token=secret-value gsk_abcdefghij");
  assert.equal(nonError.message.includes("secret-value"), false);
  assert.equal(nonError.message.includes("gsk_abcdefghij"), false);
  assert.deepEqual(sanitizeErrorForLog(null), { name: null, code: null, message: null });
});

test("error categories distinguish validation, auth, conflict, database and aborts", () => {
  assert.equal(classifyErrorCategory({ status: 422 }), "VALIDATION_ERROR");
  assert.equal(classifyErrorCategory({ status: 401 }), "AUTH_ERROR");
  assert.equal(classifyErrorCategory({ status: 409 }), "CONFLICT");
  assert.equal(classifyErrorCategory({ status: 500 }), "INTERNAL_ERROR");
  assert.equal(classifyErrorCategory({ status: 504, error: { name: "AbortError" } }), "TIMEOUT");
  assert.equal(classifyErrorCategory({ error: { name: "NeonDbError", code: "23505" } }), "DATABASE_ERROR");
  assert.equal(classifyErrorCategory({ source: "provider" }), "PROVIDER_ERROR");
});

test("route wrapper propagates request IDs and structures logs", async () => {
  const lines = [];
  const originalInfo = console.info;
  console.info = (line) => lines.push(line);
  try {
    const handler = withApiRequestContext("/api/test", async (request) => {
      const context = getRequestContext();
      assert.equal(context?.requestId, "client-request-id-1234");
      assert.equal(context?.route, "/api/test");
      assert.equal(context?.method, "POST");
      logApiEvent({
        level: "info",
        operation: "test_operation",
        outcome: "ok",
        status: 200,
        tradeId: "trade-1",
        accountId: "account-1",
      });
      return Response.json({ ok: true });
    });
    const response = await handler(
      new Request("https://example.test/api/test", {
        method: "POST",
        headers: { "x-request-id": "client-request-id-1234" },
      }),
    );
    assert.equal(response.status, 200);
    assert.equal(response.headers.get("x-request-id"), "client-request-id-1234");
    assert.equal(lines.length, 1);
    const record = JSON.parse(lines[0]);
    assert.equal(record.requestId, "client-request-id-1234");
    assert.equal(record.route, "/api/test");
    assert.equal(record.method, "POST");
    assert.equal(record.operation, "test_operation");
    assert.equal(record.outcome, "ok");
    assert.equal(record.status, 200);
    assert.equal(record.tradeId, "trade-1");
    assert.equal(record.accountId, "account-1");
    assert.equal(typeof record.durationMs, "number");
  } finally {
    console.info = originalInfo;
  }
});

test("route wrapper replaces unsafe IDs and returns a safe 500 on unhandled errors", async () => {
  const lines = [];
  const originalError = console.error;
  console.error = (line) => lines.push(line);
  try {
    const handler = withApiRequestContext("/api/boom", async () => {
      throw new Error("database password=secret-value Bearer abc.def");
    });
    const response = await handler(
      new Request("https://example.test/api/boom", { headers: { "x-request-id": "bad id" } }),
    );
    assert.equal(response.status, 500);
    const requestId = response.headers.get("x-request-id");
    assert.ok(requestId && requestId.length >= 8);
    assert.notEqual(requestId, "bad id");
    const body = await response.json();
    assert.deepEqual(body, { error: "Internal server error" });
    const record = JSON.parse(lines[0]);
    assert.equal(record.requestId, requestId);
    assert.equal(record.outcome, "unhandled_error");
    assert.equal(record.status, 500);
    assert.equal(record.errorMessage.includes("secret-value"), false);
    assert.equal(record.errorMessage.includes("abc.def"), false);
  } finally {
    console.error = originalError;
  }
});
