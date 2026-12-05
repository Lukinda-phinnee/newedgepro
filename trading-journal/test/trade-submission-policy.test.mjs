import test from "node:test";
import assert from "node:assert/strict";
import { getTradeSubmissionDisposition } from "../src/lib/trade-submission-policy.mjs";

test("ACCEPT is eligible for persistence", () => {
  assert.equal(getTradeSubmissionDisposition("ACCEPT"), "PERSIST");
});

test("WARN remains persistable with its recorded warning", () => {
  assert.equal(getTradeSubmissionDisposition("WARN"), "PERSIST");
});

test("BLOCK cannot be persisted as a trade", () => {
  assert.equal(getTradeSubmissionDisposition("BLOCK"), "BLOCK");
});

test("missing or unknown rule configuration fails closed", () => {
  assert.equal(getTradeSubmissionDisposition(undefined), "BLOCK");
  assert.equal(getTradeSubmissionDisposition("UNKNOWN"), "BLOCK");
});
