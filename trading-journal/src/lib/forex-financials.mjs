const CURRENCIES = new Set(["USD", "EUR", "GBP", "JPY", "CHF", "CAD", "AUD", "NZD"]);
const DEFAULT_CONTRACT_SIZE = 100_000;
const SCALE = 10n ** 12n;

function decimal(value, label) {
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

function divide(a, b, label) {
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

function multiply(a, b) {
  const product = a * b;
  const quotient = product / SCALE;
  const remainder = product % SCALE;
  const absRemainder = remainder < 0n ? -remainder : remainder;
  const adjustment = absRemainder * 2n >= SCALE ? (product < 0n ? -1n : 1n) : 0n;
  return quotient + adjustment;
}

function roundCurrency(value) {
  const cents = value / 10_000_000_000n;
  const remainder = value % 10_000_000_000n;
  const absRemainder = remainder < 0n ? -remainder : remainder;
  const adjustment = absRemainder * 2n >= 10_000_000_000n ? (value < 0n ? -1n : 1n) : 0n;
  const roundedCents = cents + adjustment;
  return Number(roundedCents) / 100;
}

function roundRiskUp(value) {
  if (value <= 0n) return 0;
  const cents = (value + 9_999_999_999n) / 10_000_000_000n;
  return Number(cents) / 100;
}

export function getForexPair(symbol) {
  const pair = String(symbol ?? "").trim().toUpperCase().replace(/[^A-Z]/g, "");
  if (pair.length !== 6) return null;
  const baseCurrency = pair.slice(0, 3);
  const quoteCurrency = pair.slice(3, 6);
  if (baseCurrency === quoteCurrency || !CURRENCIES.has(baseCurrency) || !CURRENCIES.has(quoteCurrency)) return null;
  return { symbol: pair, baseCurrency, quoteCurrency };
}

function getQuoteToAccountRate({ pair, accountCurrency, referencePrice, quoteToAccountRate }) {
  const account = String(accountCurrency ?? "").trim().toUpperCase();
  if (!CURRENCIES.has(account)) throw new Error("A supported three-letter account currency is required.");
  if (account === pair.quoteCurrency) return SCALE;
  if (account === pair.baseCurrency) {
    const price = decimal(referencePrice, "Reference price");
    if (price <= 0n) throw new Error("Reference price must be greater than zero.");
    return divide(SCALE, price, "Reference price");
  }
  if (quoteToAccountRate === undefined || quoteToAccountRate === null || quoteToAccountRate === "") {
    throw new Error(`A quote-to-account conversion rate (${pair.quoteCurrency} to ${account}) is required.`);
  }
  const rate = decimal(quoteToAccountRate, "Quote-to-account conversion rate");
  if (rate <= 0n) throw new Error("Quote-to-account conversion rate must be greater than zero.");
  return rate;
}

function validateCommon({ entryPrice, quantityLots, contractSize }) {
  const entry = decimal(entryPrice, "Entry price");
  const lots = decimal(quantityLots, "Position size in lots");
  const contract = decimal(contractSize ?? DEFAULT_CONTRACT_SIZE, "Contract size");
  if (entry <= 0n) throw new Error("Entry price must be greater than zero.");
  if (lots <= 0n) throw new Error("Position size must be greater than zero.");
  if (contract <= 0n) throw new Error("Contract size must be greater than zero.");
  return { entry, lots, contract };
}

export function calculateForexRisk({ symbol, side, entryPrice, stopLoss, quantityLots, contractSize, accountCurrency, quoteToAccountRate, fees = 0 }) {
  const pair = getForexPair(symbol);
  if (!pair) throw new Error(`Unsupported Forex instrument specification for ${String(symbol ?? "").toUpperCase()}.`);
  if (side !== "long" && side !== "short") throw new Error("Trade direction must be long or short.");
  const { entry, lots, contract } = validateCommon({ entryPrice, quantityLots, contractSize });
  const stop = decimal(stopLoss, "Stop-loss price");
  if (stop <= 0n || (side === "long" ? stop >= entry : stop <= entry)) {
    throw new Error("Stop loss must be below entry for a long trade and above entry for a short trade.");
  }
  const conversion = getQuoteToAccountRate({ pair, accountCurrency, referencePrice: stopLoss, quoteToAccountRate });
  const priceDistance = stop > entry ? stop - entry : entry - stop;
  const units = multiply(lots, contract);
  const riskQuote = multiply(priceDistance, units);
  const riskAccount = multiply(riskQuote, conversion);
  const feeAmount = decimal(fees, "Fees");
  if (feeAmount < 0n) throw new Error("Fees cannot be negative.");
  return roundRiskUp(riskAccount + feeAmount);
}

export function calculateForexPnl({ symbol, side, entryPrice, exitPrice, quantityLots, contractSize, accountCurrency, quoteToAccountRate, fees = 0 }) {
  const pair = getForexPair(symbol);
  if (!pair) throw new Error(`Unsupported Forex instrument specification for ${String(symbol ?? "").toUpperCase()}.`);
  if (side !== "long" && side !== "short") throw new Error("Trade direction must be long or short.");
  const { entry, lots, contract } = validateCommon({ entryPrice, quantityLots, contractSize });
  const exit = decimal(exitPrice, "Exit price");
  if (exit <= 0n) throw new Error("Exit price must be greater than zero.");
  const conversion = getQuoteToAccountRate({ pair, accountCurrency, referencePrice: exitPrice, quoteToAccountRate });
  const signedMove = side === "long" ? exit - entry : entry - exit;
  const units = multiply(lots, contract);
  const grossQuote = multiply(signedMove, units);
  const grossAccount = multiply(grossQuote, conversion);
  const feeAmount = decimal(fees, "Fees");
  if (feeAmount < 0n) throw new Error("Fees cannot be negative.");
  return roundCurrency(grossAccount - feeAmount);
}

export function calculateForexNotional({ symbol, entryPrice, quantityLots, contractSize, accountCurrency, quoteToAccountRate }) {
  const pair = getForexPair(symbol);
  if (!pair) throw new Error(`Unsupported Forex instrument specification for ${String(symbol ?? "").toUpperCase()}.`);
  const { entry, lots, contract } = validateCommon({ entryPrice, quantityLots, contractSize });
  const conversion = getQuoteToAccountRate({ pair, accountCurrency, referencePrice: entryPrice, quoteToAccountRate });
  const units = multiply(lots, contract);
  const notionalQuote = multiply(entry, units);
  return roundCurrency(multiply(notionalQuote, conversion));
}

export function calculateForexPipInfo({ symbol, entryPrice, exitPrice = null, side, stopLoss = null, takeProfit = null }) {
  const pair = getForexPair(symbol);
  if (!pair) return null;
  if (side !== "long" && side !== "short") throw new Error("Trade direction must be long or short.");
  const entry = decimal(entryPrice, "Entry price");
  if (entry <= 0n) throw new Error("Entry price must be greater than zero.");
  const pipSize = decimal(pair.quoteCurrency === "JPY" ? "0.01" : "0.0001", "Pip size");
  const toPips = (movement) => Number(divide(movement, pipSize)) / Number(SCALE);
  const roundOne = (value) => Math.round(value * 10) / 10;

  let diff = null;
  let pipsFormatted = null;
  if (exitPrice !== null && exitPrice !== undefined) {
    const exit = decimal(exitPrice, "Exit price");
    if (exit <= 0n) throw new Error("Exit price must be greater than zero.");
    const signedMovement = side === "long" ? exit - entry : entry - exit;
    diff = roundOne(toPips(signedMovement));
    pipsFormatted = `${diff >= 0 ? "+" : ""}${diff.toFixed(1)} pips`;
  }

  let slPips = null;
  if (stopLoss !== null && stopLoss !== undefined) {
    const stop = decimal(stopLoss, "Stop-loss price");
    const valid = side === "long" ? stop < entry : stop > entry;
    if (valid) slPips = roundOne(toPips(stop > entry ? stop - entry : entry - stop));
  }

  let tpPips = null;
  if (takeProfit !== null && takeProfit !== undefined) {
    const target = decimal(takeProfit, "Take-profit price");
    const valid = side === "long" ? target > entry : target < entry;
    if (valid) tpPips = roundOne(toPips(target > entry ? target - entry : entry - target));
  }

  const riskRewardRatio = slPips && tpPips ? `1:${(tpPips / slPips).toFixed(1)}` : null;
  const rMultiple = diff !== null && slPips ? roundOne(diff / slPips) : null;
  return { unit: "pips", pipSize: Number(pipSize) / Number(SCALE), diff, pipsFormatted, slPips, tpPips, riskRewardRatio, rMultiple };
}

export function calculateRiskPercent(riskAmount, balance) {
  const risk = decimal(riskAmount, "Risk amount");
  const equity = decimal(balance, "Account balance");
  if (risk < 0n || equity <= 0n) throw new Error("Risk must be non-negative and account balance must be positive.");
  return Number(divide(risk * 100n, equity, "Account balance")) / Number(SCALE);
}
