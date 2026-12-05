import { createHash } from "node:crypto";

function normalize(value) {
  if (Array.isArray(value)) return value.map(normalize);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, normalize(value[key])]));
  }
  return value;
}

export function canonicalizeRequest(value) {
  return JSON.stringify(normalize(value));
}

export function hashTradeRequest(value) {
  return createHash("sha256").update(canonicalizeRequest(value), "utf8").digest("hex");
}

export function isValidIdempotencyKey(value) {
  return typeof value === "string" && value.length >= 8 && value.length <= 128 && /^[A-Za-z0-9._:-]+$/.test(value);
}
