import test from "node:test";
import assert from "node:assert/strict";
import { canonicalizeRequest, hashTradeRequest, isValidIdempotencyKey } from "../src/lib/trade-idempotency.mjs";

test("canonical request hash ignores object key order but preserves array order", () => {
  assert.equal(hashTradeRequest({ account: "a", nested: { z: 1, b: 2 } }), hashTradeRequest({ nested: { b: 2, z: 1 }, account: "a" }));
  assert.notEqual(hashTradeRequest({ values: [1, 2] }), hashTradeRequest({ values: [2, 1] }));
  assert.equal(canonicalizeRequest({ b: 1, a: 2 }), '{"a":2,"b":1}');
});

test("idempotency keys use bounded safe characters", () => {
  assert.equal(isValidIdempotencyKey("close:trade-123"), true);
  assert.equal(isValidIdempotencyKey("short"), false);
  assert.equal(isValidIdempotencyKey("bad key length"), false);
  assert.equal(isValidIdempotencyKey("x".repeat(129)), false);
});
