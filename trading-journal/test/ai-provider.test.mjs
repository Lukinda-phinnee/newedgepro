import assert from "node:assert/strict";
import { test } from "node:test";

import {
  AI_MAX_RETRY_ATTEMPTS,
  AI_REQUEST_TIMEOUT_MS,
  callAiJson,
  sanitizeAiErrorForClient,
} from "../src/lib/ai-provider.mjs";

function jsonResponse(body, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

const base = {
  url: "https://provider.example/v1/chat",
  sleep: async () => {},
  init: { method: "POST", body: "{}" },
};

test("defaults are bounded", () => {
  assert.equal(AI_REQUEST_TIMEOUT_MS, 15_000);
  assert.equal(AI_MAX_RETRY_ATTEMPTS, 2);
});

test("returns parsed JSON on first success", async () => {
  let calls = 0;
  const result = await callAiJson({
    ...base,
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({ ok: true });
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.attempts, 1);
  assert.equal(calls, 1);
  assert.deepEqual(result.data, { ok: true });
});

test("retries transient 5xx once and can succeed", async () => {
  let calls = 0;
  const result = await callAiJson({
    ...base,
    fetchImpl: async () => {
      calls += 1;
      return calls === 1 ? jsonResponse({}, 503) : jsonResponse({ ok: true });
    },
  });
  assert.equal(result.ok, true);
  assert.equal(result.attempts, 2);
  assert.equal(calls, 2);
});

test("never retries authentication or request validation failures", async () => {
  for (const status of [400, 401, 403, 422]) {
    let calls = 0;
    const result = await callAiJson({
      ...base,
      fetchImpl: async () => {
        calls += 1;
        return jsonResponse({}, status);
      },
    });
    assert.equal(result.ok, false);
    assert.equal(calls, 1, String(status));
    assert.equal(result.attempts, 1);
  }
});

test("retry count is capped for persistent rate limits", async () => {
  let calls = 0;
  const result = await callAiJson({
    ...base,
    maxRetries: 99,
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({}, 429);
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "RATE_LIMITED");
  assert.equal(calls, AI_MAX_RETRY_ATTEMPTS);
  assert.equal(result.attempts, AI_MAX_RETRY_ATTEMPTS);
});

test("network failures retry then report NETWORK_ERROR", async () => {
  let calls = 0;
  const result = await callAiJson({
    ...base,
    fetchImpl: async () => {
      calls += 1;
      throw new TypeError("fetch failed");
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "NETWORK_ERROR");
  assert.equal(calls, 2);
});

test("per-attempt timeout aborts the request and does not retry", async () => {
  let calls = 0;
  const result = await callAiJson({
    ...base,
    timeoutMs: 25,
    fetchImpl: async (_url, init) => {
      calls += 1;
      await new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      });
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "TIMEOUT");
  assert.equal(result.attempts, 1);
  assert.equal(calls, 1);
});

test("caller abort cancels before and during the call without retries", async () => {
  let calls = 0;
  const preAborted = new AbortController();
  preAborted.abort();
  const before = await callAiJson({
    ...base,
    signal: preAborted.signal,
    fetchImpl: async () => {
      calls += 1;
      return jsonResponse({});
    },
  });
  assert.equal(before.ok, false);
  assert.equal(before.error.code, "ABORTED");
  assert.equal(before.attempts, 0);
  assert.equal(calls, 0);

  const during = new AbortController();
  const pending = callAiJson({
    ...base,
    signal: during.signal,
    fetchImpl: async (_url, init) => {
      calls += 1;
      await new Promise((_resolve, reject) => {
        init.signal.addEventListener("abort", () => reject(Object.assign(new Error("aborted"), { name: "AbortError" })));
      });
    },
  });
  during.abort();
  const result = await pending;
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "ABORTED");
  assert.equal(calls, 1);
});

test("invalid JSON responses are classified without retrying", async () => {
  let calls = 0;
  const result = await callAiJson({
    ...base,
    fetchImpl: async () => {
      calls += 1;
      return new Response("<html>not json</html>", { status: 200 });
    },
  });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, "INVALID_RESPONSE");
  assert.equal(calls, 1);
});

test("client-facing AI errors use safe generic messages", () => {
  const timeout = sanitizeAiErrorForClient({ code: "TIMEOUT", status: "TIMEOUT" });
  assert.equal(timeout.message.includes("did not respond in time"), true);
  const unknown = sanitizeAiErrorForClient({ code: "SOMETHING", status: 500 });
  assert.equal(unknown.status, "SOMETHING");
  assert.equal(unknown.message.includes("temporarily unavailable"), true);
});