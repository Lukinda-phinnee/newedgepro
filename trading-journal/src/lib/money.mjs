/**
 * Fixed-point decimal primitives shared by every financial calculation.
 *
 * Values are integers scaled by 10^12 so monetary arithmetic never passes
 * through binary floating point. This module contains no trading rules: it is
 * the arithmetic substrate for the single calculation engine in
 * `trade-financials.mjs` and the Forex routines in `forex-financials.mjs`.
 */

export const SCALE = 10n ** 12n;

export function decimal(value, label) {
  if (typeof value !== "number" && typeof value !== "string") throw new Error(`${label} must be a finite decimal number.`);
  const source = String(value).trim();
  if (!/^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(source)) throw new Error(`${label} must be a finite decimal number.`);
  const parsed = Number(source);
  if (!Number.isFinite(parsed)) throw new Error(`${label} must be a finite decimal number.`);
  const [coefficient, exponentText] = source.toLowerCase().split("e");
  const exponent = Number(exponentText || 0);
  const negative = coefficient.startsWith("-");
  const unsigned = coefficient.replace(/^[+-]/, "");
  const [whole = "0", fraction = ""] = unsigned.split(".");
  let digits = BigInt(`${whole || "0"}${fraction}` || "0");
  let scale = fraction.length - exponent;
  if (scale < 0) {
    digits *= 10n ** BigInt(-scale);
    scale = 0;
  }
  if (scale > 24) throw new Error(`${label} has excessive decimal precision.`);
  const numerator = negative ? -digits : digits;
  if (scale <= 12) return numerator * (10n ** BigInt(12 - scale));
  const divisor = 10n ** BigInt(scale - 12);
  const abs = numerator < 0n ? -numerator : numerator;
  const rounded = (abs + divisor / 2n) / divisor;
  return numerator < 0n ? -rounded : rounded;
}

export function divide(a, b, label) {
  if (b === 0n) throw new Error(`${label} cannot be zero.`);
  const numerator = a * SCALE;
  const quotient = numerator / b;
  const remainder = numerator % b;
  if (remainder === 0n) return quotient;
  const absRemainder = remainder < 0n ? -remainder : remainder;
  const absDivisor = b < 0n ? -b : b;
  const adjustment = absRemainder * 2n >= absDivisor ? (numerator < 0n !== b < 0n ? -1n : 1n) : 0n;
  return quotient + adjustment;
}

export function multiply(a, b) {
  const product = a * b;
  const quotient = product / SCALE;
  const remainder = product % SCALE;
  const absRemainder = remainder < 0n ? -remainder : remainder;
  const adjustment = absRemainder * 2n >= SCALE ? (product < 0n ? -1n : 1n) : 0n;
  return quotient + adjustment;
}

export function roundCurrency(value) {
  const cents = value / 10_000_000_000n;
  const remainder = value % 10_000_000_000n;
  const absRemainder = remainder < 0n ? -remainder : remainder;
  const adjustment = absRemainder * 2n >= 10_000_000_000n ? (value < 0n ? -1n : 1n) : 0n;
  const roundedCents = cents + adjustment;
  return Number(roundedCents) / 100;
}

export function roundRiskUp(value) {
  if (value <= 0n) return 0;
  const cents = (value + 9_999_999_999n) / 10_000_000_000n;
  return Number(cents) / 100;
}

/** Convert a scaled integer to a JS number with `digits` decimal places. */
export function toNumber(value, digits = 8) {
  const factor = 10 ** digits;
  return Math.round((Number(value) / Number(SCALE)) * factor) / factor;
}
