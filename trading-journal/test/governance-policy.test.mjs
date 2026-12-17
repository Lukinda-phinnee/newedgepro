import test from "node:test";
import assert from "node:assert/strict";
import {
  classifyUnavailableFinancial,
  deriveVerdict,
  getSubmissionDisposition,
  isHardBlockConsequence,
  RULE_CLASSIFICATIONS,
} from "../src/lib/governance-policy.mjs";
import { getTradeSubmissionDisposition } from "../src/lib/trade-submission-policy.mjs";

const hard = (classification, extra = {}) => ({ consequence: "BLOCK_TRADE", classification, ...extra });
const warn = (extra = {}) => ({ consequence: "WARN", classification: RULE_CLASSIFICATIONS.RULE_BREACH, ...extra });

test("no triggered rules is ACCEPT", () => {
  assert.equal(deriveVerdict([]), "ACCEPT");
});

test("warning-only triggers produce WARN", () => {
  assert.equal(deriveVerdict([warn()]), "WARN");
});

test("a real rule breach with hard consequence produces BLOCK", () => {
  assert.equal(deriveVerdict([hard(RULE_CLASSIFICATIONS.RULE_BREACH)]), "BLOCK");
});

test("missing conversion, stop loss or mandatory data produces UNVERIFIED, never ACCEPT/BLOCK", () => {
  assert.equal(deriveVerdict([hard(RULE_CLASSIFICATIONS.UNVERIFIED_FINANCIAL)]), "UNVERIFIED");
  assert.equal(deriveVerdict([hard(RULE_CLASSIFICATIONS.MISSING_INFORMATION)]), "UNVERIFIED");
  assert.equal(deriveVerdict([hard(RULE_CLASSIFICATIONS.UNSUPPORTED_INSTRUMENT)]), "UNVERIFIED");
  assert.equal(deriveVerdict([hard(RULE_CLASSIFICATIONS.INVALID_CONFIGURATION)]), "UNVERIFIED");
});

test("mixed unverified and real breach fails closed as BLOCK", () => {
  const verdict = deriveVerdict([
    hard(RULE_CLASSIFICATIONS.UNVERIFIED_FINANCIAL),
    hard(RULE_CLASSIFICATIONS.RULE_BREACH),
  ]);
  assert.equal(verdict, "BLOCK");
});

test("account-state hard restriction is BLOCK, not UNVERIFIED", () => {
  assert.equal(deriveVerdict([hard(RULE_CLASSIFICATIONS.ACCOUNT_STATE)]), "BLOCK");
});

test("system restriction is BLOCK", () => {
  assert.equal(deriveVerdict([hard(RULE_CLASSIFICATIONS.SYSTEM_RESTRICTION)]), "BLOCK");
});

test("only ACCEPT/WARN may be persisted; UNVERIFIED and BLOCK are blocked", () => {
  assert.equal(getSubmissionDisposition("ACCEPT"), "accepted");
  assert.equal(getSubmissionDisposition("WARN"), "warned");
  assert.equal(getSubmissionDisposition("BLOCK"), "blocked");
  assert.equal(getSubmissionDisposition("UNVERIFIED"), "blocked");
  assert.equal(getSubmissionDisposition("SOMETHING_ELSE"), "blocked");
});

test("trade submission policy maps ACCEPT/WARN to PERSIST and UNVERIFIED/BLOCK to BLOCK", () => {
  assert.equal(getTradeSubmissionDisposition("ACCEPT"), "PERSIST");
  assert.equal(getTradeSubmissionDisposition("WARN"), "PERSIST");
  assert.equal(getTradeSubmissionDisposition("UNVERIFIED"), "BLOCK");
  assert.equal(getTradeSubmissionDisposition("BLOCK"), "BLOCK");
  assert.equal(getTradeSubmissionDisposition(undefined), "BLOCK");
});

test("engine financial status maps to the correct unavailable classification", () => {
  assert.equal(classifyUnavailableFinancial("MISSING_CONVERSION_RATE"), RULE_CLASSIFICATIONS.UNVERIFIED_FINANCIAL);
  assert.equal(classifyUnavailableFinancial("UNSUPPORTED_INSTRUMENT"), RULE_CLASSIFICATIONS.UNSUPPORTED_INSTRUMENT);
  assert.equal(classifyUnavailableFinancial("INVALID_INPUT"), RULE_CLASSIFICATIONS.INVALID_CONFIGURATION);
  assert.equal(classifyUnavailableFinancial("MISSING_DATA"), RULE_CLASSIFICATIONS.MISSING_INFORMATION);
  assert.equal(classifyUnavailableFinancial(null), RULE_CLASSIFICATIONS.MISSING_INFORMATION);
});

test("hard consequences are recognised", () => {
  for (const consequence of ["BLOCK", "BLOCK_TRADE", "LOCK_ACCOUNT", "COOLDOWN"]) {
    assert.equal(isHardBlockConsequence(consequence), true);
  }
  assert.equal(isHardBlockConsequence("WARN"), false);
});

test("unverified financial input can never be accepted even when no warn exists", () => {
  const verdict = deriveVerdict([hard(RULE_CLASSIFICATIONS.UNVERIFIED_FINANCIAL)]);
  assert.notEqual(verdict, "ACCEPT");
  assert.notEqual(verdict, "WARN");
  assert.equal(getSubmissionDisposition(verdict), "blocked");
});
