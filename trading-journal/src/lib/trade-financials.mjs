/**
 * EdgePro trade financial engine.
 *
 * One authoritative implementation of risk, reward, R:R, R-multiple, P&L and
 * notional for every asset class the journal supports. Callers must treat the
 * returned status objects as the source of truth: a `null` value always comes
 * with a `reason` explaining why the calculation is impossible.
 *
 * No function here guesses a conversion rate, flips a stop loss with Math.abs,
 * or converts an invalid configuration into a valid-looking number.
 */

import {
  calculateForexNotional,
  calculateForexPnl,
  calculateForexRisk,
  getForexPair,
} from "./forex-financials.mjs";
import { decimal, divide, multiply, roundCurrency, roundRiskUp, toNumber } from "./money.mjs";

export const FINANCIAL_STATUS = Object.freeze({
  VALID: "VALID",
  MISSING_DATA: "MISSING_DATA",
  INVALID_INPUT: "INVALID_INPUT",
  UNSUPPORTED_INSTRUMENT: "UNSUPPORTED_INSTRUMENT",
  MISSING_CONVERSION_RATE: "MISSING_CONVERSION_RATE",
});

export const TRADE_FINANCIAL_VERSION = "edgepro-trade-financials-1";

const DEFAULT_FOREX_CONTRACT_SIZE = 100_000;
const CURRENCY_PATTERN = /^[A-Z]{3}$/;

const FX_PIP_SIZE = { JPY: 0.01, default: 0.0001 };
const FX_PRICE_DECIMALS = { JPY: 3, default: 5 };

/**
 * Contract specifications for the non-Forex instruments the journal exposes.
 * `multiplier` is the quote-currency value of a one-point price move for one
 * unit of `quantity` (one contract, one share or one coin).
 */
const CONTRACT_SPECS = {
  // CME / CBOT / EUREX futures
  NQ: { assetClass: "futures", quoteCurrency: "USD", multiplier: 20, tickSize: 0.25, priceDecimals: 2, quantityDecimals: 0 },
  MNQ: { assetClass: "futures", quoteCurrency: "USD", multiplier: 2, tickSize: 0.25, priceDecimals: 2, quantityDecimals: 0 },
  ES: { assetClass: "futures", quoteCurrency: "USD", multiplier: 50, tickSize: 0.25, priceDecimals: 2, quantityDecimals: 0 },
  MES: { assetClass: "futures", quoteCurrency: "USD", multiplier: 5, tickSize: 0.25, priceDecimals: 2, quantityDecimals: 0 },
  YM: { assetClass: "futures", quoteCurrency: "USD", multiplier: 5, tickSize: 1, priceDecimals: 0, quantityDecimals: 0 },
  MYM: { assetClass: "futures", quoteCurrency: "USD", multiplier: 0.5, tickSize: 1, priceDecimals: 0, quantityDecimals: 0 },
  RTY: { assetClass: "futures", quoteCurrency: "USD", multiplier: 50, tickSize: 0.1, priceDecimals: 2, quantityDecimals: 0 },
  M2K: { assetClass: "futures", quoteCurrency: "USD", multiplier: 5, tickSize: 0.1, priceDecimals: 2, quantityDecimals: 0 },
  GC: { assetClass: "futures", quoteCurrency: "USD", multiplier: 100, tickSize: 0.1, priceDecimals: 2, quantityDecimals: 0 },
  MGC: { assetClass: "futures", quoteCurrency: "USD", multiplier: 10, tickSize: 0.1, priceDecimals: 2, quantityDecimals: 0 },
  SI: { assetClass: "futures", quoteCurrency: "USD", multiplier: 5000, tickSize: 0.005, priceDecimals: 3, quantityDecimals: 0 },
  CL: { assetClass: "futures", quoteCurrency: "USD", multiplier: 1000, tickSize: 0.01, priceDecimals: 2, quantityDecimals: 0 },
  MCL: { assetClass: "futures", quoteCurrency: "USD", multiplier: 100, tickSize: 0.01, priceDecimals: 2, quantityDecimals: 0 },
  NG: { assetClass: "futures", quoteCurrency: "USD", multiplier: 10000, tickSize: 0.001, priceDecimals: 3, quantityDecimals: 0 },
  ZB: { assetClass: "futures", quoteCurrency: "USD", multiplier: 1000, tickSize: 0.03125, priceDecimals: 5, quantityDecimals: 0 },
  ZN: { assetClass: "futures", quoteCurrency: "USD", multiplier: 1000, tickSize: 0.015625, priceDecimals: 5, quantityDecimals: 0 },
  FDAX: { assetClass: "futures", quoteCurrency: "EUR", multiplier: 25, tickSize: 0.5, priceDecimals: 2, quantityDecimals: 0 },
  // Spot metals quoted in USD
  XAUUSD: { assetClass: "metal", quoteCurrency: "USD", multiplier: 100, tickSize: 0.01, priceDecimals: 2 },
  XAGUSD: { assetClass: "metal", quoteCurrency: "USD", multiplier: 5000, tickSize: 0.001, priceDecimals: 3 },
  // Crypto majors
  BTCUSD: { assetClass: "crypto", quoteCurrency: "USD", multiplier: 1, tickSize: 0.01, priceDecimals: 8 },
  ETHUSD: { assetClass: "crypto", quoteCurrency: "USD", multiplier: 1, tickSize: 0.01, priceDecimals: 8 },
  SOLUSD: { assetClass: "crypto", quoteCurrency: "USD", multiplier: 1, tickSize: 0.01, priceDecimals: 8 },
  XRPUSD: { assetClass: "crypto", quoteCurrency: "USD", multiplier: 1, tickSize: 0.0001, priceDecimals: 8 },
  BNBUSD: { assetClass: "crypto", quoteCurrency: "USD", multiplier: 1, tickSize: 0.01, priceDecimals: 8 },
  DOGEUSD: { assetClass: "crypto", quoteCurrency: "USD", multiplier: 1, tickSize: 0.00001, priceDecimals: 8 },
  ADAUSD: { assetClass: "crypto", quoteCurrency: "USD", multiplier: 1, tickSize: 0.0001, priceDecimals: 8 },
  AVAXUSD: { assetClass: "crypto", quoteCurrency: "USD", multiplier: 1, tickSize: 0.01, priceDecimals: 8 },
};

class FinancialError extends Error {
  constructor(status, message) {
    super(message);
    this.name = "FinancialError";
    this.financialStatus = status;
  }
}

const ok = (value) => ({ status: FINANCIAL_STATUS.VALID, value, reason: null });
const fail = (status, reason) => ({ status, value: null, reason });

function normalizeSymbol(symbol) {
  return String(symbol ?? "").trim().toUpperCase().replace(/\s+/g, "").replace(/=F$/, "");
}

function normalizeCurrency(value) {
  const currency = String(value ?? "").trim().toUpperCase();
  return CURRENCY_PATTERN.test(currency) ? currency : null;
}

function assertPositivePrice(value, label) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed <= 0) {
    throw new FinancialError(FINANCIAL_STATUS.INVALID_INPUT, `${label} must be a positive number.`);
  }
  return parsed;
}

function decimalPlaces(value) {
  const text = String(value).trim();
  const match = /^[+-]?\d*\.(\d+)$/.exec(text);
  if (match) return match[1].length;
  return 0;
}

function instrumentFromSpec(symbol, spec) {
  const quoteCurrency = spec.quoteCurrency;
  return {
    symbol,
    assetClass: spec.assetClass,
    baseCurrency: spec.baseCurrency ?? null,
    quoteCurrency,
    multiplier: spec.multiplier,
    tickSize: spec.tickSize,
    priceDecimals: spec.priceDecimals,
    quantityDecimals: spec.quantityDecimals ?? null,
    distanceUnit: spec.assetClass === "forex" ? "pips" : "pts",
  };
}

/**
 * Resolve the financial specification for a symbol. Broker prefixes/suffixes
 * are handled by the shared Forex parser; everything else must be a known
 * contract or an explicit caller-supplied specification.
 */
export function resolveInstrument(symbol, overrides = {}) {
  const cleaned = normalizeSymbol(symbol);
  if (!cleaned) {
    throw new FinancialError(FINANCIAL_STATUS.MISSING_DATA, "An instrument symbol is required.");
  }

  const pair = getForexPair(cleaned);
  if (pair) {
    const jpy = pair.quoteCurrency === "JPY";
    return instrumentFromSpec(pair.symbol, {
      assetClass: "forex",
      baseCurrency: pair.baseCurrency,
      quoteCurrency: pair.quoteCurrency,
      multiplier: overrides.contractSize ?? DEFAULT_FOREX_CONTRACT_SIZE,
      tickSize: jpy ? FX_PIP_SIZE.JPY : FX_PIP_SIZE.default,
      priceDecimals: jpy ? FX_PRICE_DECIMALS.JPY : FX_PRICE_DECIMALS.default,
    });
  }

  const known = CONTRACT_SPECS[cleaned];
  if (known) return instrumentFromSpec(cleaned, known);

  const overrideQuote = normalizeCurrency(overrides.quoteCurrency);
  if (overrides.multiplier && overrideQuote && overrides.tickSize) {
    return instrumentFromSpec(cleaned, {
      assetClass: overrides.assetClass ?? "contract",
      quoteCurrency: overrideQuote,
      multiplier: Number(overrides.multiplier),
      tickSize: Number(overrides.tickSize),
      priceDecimals: Number(overrides.priceDecimals ?? 8),
      quantityDecimals: overrides.quantityDecimals ?? null,
    });
  }

  // Plain equity tickers are one share per quantity unit, quoted in USD.
  if (/^[A-Z]{1,5}$/.test(cleaned)) {
    return instrumentFromSpec(cleaned, {
      assetClass: "stock",
      quoteCurrency: "USD",
      multiplier: 1,
      tickSize: 0.01,
      priceDecimals: 4,
    });
  }

  throw new FinancialError(
    FINANCIAL_STATUS.UNSUPPORTED_INSTRUMENT,
    `${cleaned} has no financial specification (contract size, multiplier and quote currency), so risk and P&L cannot be verified.`,
  );
}

function failStatus(error) {
  if (error instanceof FinancialError) return error.financialStatus;
  const message = error instanceof Error ? error.message : "";
  if (/conversion rate/i.test(message)) return FINANCIAL_STATUS.MISSING_CONVERSION_RATE;
  return FINANCIAL_STATUS.INVALID_INPUT;
}

function failReason(error) {
  return error instanceof Error ? error.message : "The financial calculation failed.";
}

/**
 * Convert a quote-currency amount into the account currency.
 * A rate is never assumed: absent a verified rate the call fails explicitly.
 */
function conversionRate({ instrument, accountCurrency, referencePrice, quoteToAccountRate }) {
  if (accountCurrency === instrument.quoteCurrency) {
    return { rate: 1, source: "quote_currency_identity" };
  }
  if (instrument.assetClass === "forex" && accountCurrency === instrument.baseCurrency) {
    const price = decimal(referencePrice, "Reference price");
    if (price <= 0n) throw new FinancialError(FINANCIAL_STATUS.INVALID_INPUT, "Reference price must be greater than zero.");
    return { rate: toNumber(divide(10n ** 12n, price), 12), source: "pair_price_inverse" };
  }
  if (quoteToAccountRate !== undefined && quoteToAccountRate !== null && quoteToAccountRate !== "") {
    const rate = Number(quoteToAccountRate);
    if (!Number.isFinite(rate) || rate <= 0) {
      throw new FinancialError(FINANCIAL_STATUS.INVALID_INPUT, "Quote-to-account conversion rate must be greater than zero.");
    }
    return { rate, source: "provided" };
  }
  throw new FinancialError(
    FINANCIAL_STATUS.MISSING_CONVERSION_RATE,
    `A verified ${instrument.quoteCurrency}-to-${accountCurrency} conversion rate is unavailable, so ${instrument.quoteCurrency} risk cannot be expressed in ${accountCurrency}.`,
  );
}

function genericAmount({ instrument, priceDistance, quantity, rate }) {
  const units = multiply(decimal(quantity, "Position size"), decimal(instrument.multiplier, "Instrument multiplier"));
  const quoteAmount = multiply(decimal(priceDistance, "Price distance"), units);
  return multiply(quoteAmount, decimal(rate, "Conversion rate"));
}

/**
 * Evaluate every financial dimension of a trade from the raw inputs.
 *
 * @param {object} input
 * @param {string} input.symbol
 * @param {"long"|"short"} input.side
 * @param {number} input.entryPrice
 * @param {number} [input.stopLoss]
 * @param {number} [input.takeProfit]
 * @param {number|null} [input.exitPrice]
 * @param {number} input.quantity  Lots for Forex, contracts/units otherwise.
 * @param {number} [input.contractSize] Forex contract size override.
 * @param {string} input.accountCurrency
 * @param {number} [input.accountBalance] Balance snapshot at submission time.
 * @param {number|null} [input.quoteToAccountRate]
 * @param {number} [input.fees]
 * @param {object} [input.instrumentSpec]
 */
export function evaluateTradeFinancials(input) {
  const reasons = [];
  const addReason = (reason) => {
    if (reason && !reasons.includes(reason)) reasons.push(reason);
  };

  const base = {
    version: TRADE_FINANCIAL_VERSION,
    status: FINANCIAL_STATUS.INVALID_INPUT,
    reason: null,
    reasons,
    instrument: null,
    validation: {
      entry: { ok: false, reason: null },
      quantity: { ok: false, reason: null },
      stopLoss: { ok: false, reason: null },
      takeProfit: { ok: false, reason: null },
    },
    distances: { unit: null, pipSize: null, stop: null, target: null },
    riskAmount: fail(FINANCIAL_STATUS.MISSING_DATA, "Risk has not been evaluated."),
    rewardAmount: fail(FINANCIAL_STATUS.MISSING_DATA, "Reward has not been evaluated."),
    riskPercent: fail(FINANCIAL_STATUS.MISSING_DATA, "Risk percentage has not been evaluated."),
    rr: fail(FINANCIAL_STATUS.MISSING_DATA, "Risk-to-reward has not been evaluated."),
    pnl: fail(FINANCIAL_STATUS.MISSING_DATA, "P&L has not been evaluated."),
    rMultiple: fail(FINANCIAL_STATUS.MISSING_DATA, "R-multiple has not been evaluated."),
    notional: fail(FINANCIAL_STATUS.MISSING_DATA, "Notional exposure has not been evaluated."),
    returnOnAccountPercent: fail(FINANCIAL_STATUS.MISSING_DATA, "Account return has not been evaluated."),
    notionalExposurePercent: fail(FINANCIAL_STATUS.MISSING_DATA, "Notional exposure percentage has not been evaluated."),
    conversion: { rate: null, source: null, timestamp: null },
    riskVerifiable: false,
    snapshot: null,
  };

  const side = input?.side === "long" || input?.side === "short" ? input.side : null;
  if (!side) {
    const reason = "Trade direction must be long or short.";
    addReason(reason);
    return { ...base, status: FINANCIAL_STATUS.INVALID_INPUT, reason, snapshot: { input, version: TRADE_FINANCIAL_VERSION } };
  }

  let instrument;
  try {
    instrument = resolveInstrument(input.symbol, { ...(input.instrumentSpec ?? {}), contractSize: input.contractSize });
  } catch (error) {
    const status = failStatus(error);
    const reason = failReason(error);
    addReason(reason);
    return { ...base, status, reason, snapshot: { input, version: TRADE_FINANCIAL_VERSION } };
  }

  const accountCurrency = normalizeCurrency(input.accountCurrency);
  const validation = base.validation;
  let entry = null;
  let quantity = null;
  let stop = null;
  let target = null;
  let exit = null;

  try {
    entry = assertPositivePrice(input.entryPrice, "Entry price");
    if (decimalPlaces(input.entryPrice) > instrument.priceDecimals) {
      throw new FinancialError(FINANCIAL_STATUS.INVALID_INPUT, `${instrument.symbol} prices support at most ${instrument.priceDecimals} decimal places.`);
    }
    validation.entry = { ok: true, reason: null };
  } catch (error) {
    validation.entry = { ok: false, reason: failReason(error) };
    addReason(failReason(error));
  }

  try {
    const parsed = Number(input.quantity);
    if (!Number.isFinite(parsed) || parsed <= 0) {
      throw new FinancialError(FINANCIAL_STATUS.INVALID_INPUT, "Position size must be greater than zero.");
    }
    const precision = instrument.quantityDecimals;
    if (precision !== null && precision !== undefined) {
      const scale = 10 ** precision;
      const scaled = parsed * scale;
      if (Math.abs(scaled - Math.round(scaled)) > 1e-8) {
        throw new FinancialError(
          FINANCIAL_STATUS.INVALID_INPUT,
          precision === 0
            ? `${instrument.symbol} requires a whole-number contract quantity (0 decimal places). Position size ${input.quantity} is not allowed.`
            : `${instrument.symbol} quantity supports at most ${precision} decimal places. Position size ${input.quantity} is not allowed.`,
        );
      }
    }
    quantity = parsed;
    validation.quantity = { ok: true, reason: null };
  } catch (error) {
    validation.quantity = { ok: false, reason: failReason(error) };
    addReason(failReason(error));
  }

  const validateLeg = (value, label, direction) => {
    if (value === undefined || value === null || value === "") {
      return { price: null, result: fail(FINANCIAL_STATUS.MISSING_DATA, `A ${label.toLowerCase()} is required to calculate this dimension.`) };
    }
    try {
      const price = assertPositivePrice(value, label);
      if (decimalPlaces(value) > instrument.priceDecimals) {
        throw new FinancialError(FINANCIAL_STATUS.INVALID_INPUT, `${instrument.symbol} ${label.toLowerCase()} supports at most ${instrument.priceDecimals} decimal places.`);
      }
      if (price === entry) {
        throw new FinancialError(FINANCIAL_STATUS.INVALID_INPUT, `${label} cannot equal the entry price.`);
      }
      if (direction === "below" && price > entry) {
        throw new FinancialError(FINANCIAL_STATUS.INVALID_INPUT, `Stop loss ${price} is above entry ${entry} for a long trade. A long stop loss must be below entry.`);
      }
      if (direction === "above" && price < entry) {
        throw new FinancialError(FINANCIAL_STATUS.INVALID_INPUT, `Stop loss ${price} is below entry ${entry} for a short trade. A short stop loss must be above entry.`);
      }
      if (direction === "target-above" && price < entry) {
        throw new FinancialError(FINANCIAL_STATUS.INVALID_INPUT, `Take profit ${price} is below entry ${entry} for a long trade. A long target must be above entry.`);
      }
      if (direction === "target-below" && price > entry) {
        throw new FinancialError(FINANCIAL_STATUS.INVALID_INPUT, `Take profit ${price} is above entry ${entry} for a short trade. A short target must be below entry.`);
      }
      return { price, result: ok(price) };
    } catch (error) {
      const result = fail(failStatus(error), failReason(error));
      addReason(result.reason);
      return { price: null, result };
    }
  };

  const stopLeg = validateLeg(input.stopLoss, "Stop loss", side === "long" ? "below" : "above");
  stop = stopLeg.price;
  validation.stopLoss = { ok: stopLeg.result.status === FINANCIAL_STATUS.VALID, reason: stopLeg.result.reason };

  const targetLeg = validateLeg(input.takeProfit, "Take profit", side === "long" ? "target-above" : "target-below");
  target = targetLeg.price;
  validation.takeProfit = { ok: targetLeg.result.status === FINANCIAL_STATUS.VALID, reason: targetLeg.result.reason };

  try {
    if (input.exitPrice !== null && input.exitPrice !== undefined) {
      exit = assertPositivePrice(input.exitPrice, "Exit price");
    }
  } catch (error) {
    addReason(failReason(error));
  }

  const fees = Number(input.fees ?? 0);
  if (!Number.isFinite(fees) || fees < 0) {
    const reason = "Fees must be zero or greater.";
    addReason(reason);
    return {
      ...base,
      instrument,
      validation,
      status: FINANCIAL_STATUS.INVALID_INPUT,
      reason,
      snapshot: buildSnapshot(input, instrument, null),
    };
  }

  const unitPrice = instrument.tickSize;
  const toUnits = (distance) => (unitPrice > 0 ? Math.round((distance / unitPrice) * 100) / 100 : null);
  // Directional distances only: both legs were validated above, so a positive
  // signed distance proves the stop/target sits on the correct side. Math.abs
  // is never used to make a reversed leg look valid.
  const stopDistance = stop !== null && entry !== null
    ? (side === "long" ? entry - stop : stop - entry)
    : null;
  const targetDistance = target !== null && entry !== null
    ? (side === "long" ? target - entry : entry - target)
    : null;
  const distances = {
    unit: instrument.distanceUnit,
    pipSize: instrument.tickSize,
    stop: stopDistance,
    target: targetDistance,
    stopUnits: stopDistance === null ? null : toUnits(stopDistance),
    targetUnits: targetDistance === null ? null : toUnits(targetDistance),
  };

  const configInvalid = !validation.entry.ok || !validation.quantity.ok
    || (input.stopLoss !== undefined && input.stopLoss !== null && input.stopLoss !== "" && !validation.stopLoss.ok)
    || (input.takeProfit !== undefined && input.takeProfit !== null && input.takeProfit !== "" && !validation.takeProfit.ok);

  const riskAmount = fail(FINANCIAL_STATUS.MISSING_DATA, validation.stopLoss.reason ?? "A stop loss is required to calculate risk.");
  const rewardAmount = fail(FINANCIAL_STATUS.MISSING_DATA, validation.takeProfit.reason ?? "A take profit is required to calculate potential reward.");
  const riskPercent = fail(FINANCIAL_STATUS.MISSING_DATA, "Account balance is required to calculate risk percentage.");
  const rr = fail(FINANCIAL_STATUS.MISSING_DATA, "Risk-to-reward requires both a stop loss and a take profit.");
  const pnl = fail(FINANCIAL_STATUS.MISSING_DATA, "P&L requires a closed trade with an exit price.");
  const rMultiple = fail(FINANCIAL_STATUS.MISSING_DATA, "R-multiple requires a verified initial risk and a realized P&L.");
  const notional = fail(FINANCIAL_STATUS.MISSING_DATA, "Notional exposure requires an entry price.");
  const returnOnAccountPercent = fail(FINANCIAL_STATUS.MISSING_DATA, "Account return requires a verified P&L and a positive account balance snapshot.");
  const notionalExposurePercent = fail(FINANCIAL_STATUS.MISSING_DATA, "Notional exposure percentage requires a verified notional and a positive account balance snapshot.");
  let conversion = base.conversion;
  let notionalRate = null;
  let riskRate = null;
  let rewardRate = null;
  let pnlRate = null;
  let riskValue = null;
  const balance = Number(input.accountBalance);
  const balanceValid = Number.isFinite(balance) && balance > 0;

  if (stopLeg.result.status === FINANCIAL_STATUS.INVALID_INPUT) {
    Object.assign(riskAmount, fail(FINANCIAL_STATUS.INVALID_INPUT, stopLeg.result.reason));
  }
  if (targetLeg.result.status === FINANCIAL_STATUS.INVALID_INPUT) {
    Object.assign(rewardAmount, fail(FINANCIAL_STATUS.INVALID_INPUT, targetLeg.result.reason));
  }

  // Forex/metal pairs priced in the account currency's base leg convert at the
  // price observed for the specific leg: entry for notional, stop for risk,
  // target for reward, exit for realised P&L. One stale reference price is
  // never reused for every dimension.
  const isPriceConverted = instrument.assetClass === "forex" || instrument.assetClass === "metal";
  let conversionSourceBase = "quote_currency_identity";
  try {
    if (!accountCurrency) {
      throw new FinancialError(FINANCIAL_STATUS.INVALID_INPUT, "A three-letter account currency is required.");
    }
    if (entry !== null && quantity !== null) {
      const rateAt = (reference) => conversionRate({
        instrument,
        accountCurrency,
        referencePrice: isPriceConverted ? (reference ?? entry) : entry,
        quoteToAccountRate: input.quoteToAccountRate,
      });
      const entryConv = rateAt(entry);
      notionalRate = entryConv.rate;
      conversionSourceBase = entryConv.source;
      const riskConv = rateAt(stop);
      riskRate = riskConv.rate;
      conversionSourceBase = riskConv.source;
      rewardRate = rateAt(target).rate;
      pnlRate = rateAt(exit).rate;
      conversion = { rate: riskRate, source: conversionSourceBase, timestamp: null };

      if (instrument.assetClass === "forex") {
        const value = calculateForexNotional({
          symbol: instrument.symbol,
          entryPrice: entry,
          quantityLots: quantity,
          contractSize: instrument.multiplier,
          accountCurrency,
          quoteToAccountRate: notionalRate,
        });
        Object.assign(notional, ok(value));
      } else {
        const quote = multiply(decimal(entry, "Entry price"), multiply(decimal(quantity, "Position size"), decimal(instrument.multiplier, "Instrument multiplier")));
        Object.assign(notional, ok(roundCurrency(multiply(quote, decimal(notionalRate, "Conversion rate")))));
      }
    }
  } catch (error) {
    const status = failStatus(error);
    const reason = failReason(error);
    addReason(reason);
    Object.assign(notional, fail(status, reason));
    Object.assign(riskAmount, fail(status, reason));
    Object.assign(rewardAmount, fail(status, reason));
    Object.assign(pnl, fail(status, reason));
    Object.assign(rMultiple, fail(status, reason));
    Object.assign(returnOnAccountPercent, fail(status, reason));
    Object.assign(notionalExposurePercent, fail(status, reason));
    notionalRate = null;
    riskRate = null;
    rewardRate = null;
    pnlRate = null;
    conversion = { rate: null, source: null, timestamp: null };
  }

  if (!configInvalid && stop !== null && entry !== null && quantity !== null && riskRate) {
    try {
      const value = instrument.assetClass === "forex"
        ? calculateForexRisk({
          symbol: instrument.symbol,
          side,
          entryPrice: entry,
          stopLoss: stop,
          quantityLots: quantity,
          contractSize: instrument.multiplier,
          accountCurrency,
          quoteToAccountRate: riskRate,
          fees,
        })
        : roundRiskUp(genericAmount({ instrument, priceDistance: stopDistance, quantity, rate: riskRate }) + decimal(fees, "Fees"));
      if (value > 0) {
        Object.assign(riskAmount, ok(value));
        riskValue = value;
      } else {
        Object.assign(riskAmount, fail(FINANCIAL_STATUS.INVALID_INPUT, "Risk at the stop loss is zero."));
      }
    } catch (error) {
      const status = failStatus(error);
      const reason = failReason(error);
      addReason(reason);
      Object.assign(riskAmount, fail(status, reason));
    }
  }

  if (!configInvalid && target !== null && entry !== null && quantity !== null && rewardRate) {
    try {
      const value = roundCurrency(genericAmount({
        instrument,
        priceDistance: targetDistance,
        quantity,
        rate: rewardRate,
      }));
      Object.assign(rewardAmount, ok(value));
    } catch (error) {
      const status = failStatus(error);
      const reason = failReason(error);
      addReason(reason);
      Object.assign(rewardAmount, fail(status, reason));
    }
  }

  const riskForPercent = riskValue ?? riskAmount.value;
  if (riskForPercent !== null && Number.isFinite(riskForPercent)) {
    if (!balanceValid) {
      Object.assign(riskPercent, fail(FINANCIAL_STATUS.MISSING_DATA, "A positive account balance snapshot is required to calculate risk percentage."));
    } else {
      const percent = toNumber(divide(decimal(riskForPercent, "Risk amount") * 100n, decimal(balance, "Account balance"), "Account balance"), 4);
      Object.assign(riskPercent, ok(percent));
    }
  } else if (riskAmount.status !== FINANCIAL_STATUS.VALID) {
    Object.assign(riskPercent, fail(riskAmount.status, riskAmount.reason));
  }

  // R:R is only meaningful when BOTH legs passed directional validation; an
  // absolute distance from a reversed stop must never become a ratio.
  if (!configInvalid && stopDistance !== null && targetDistance !== null && stopDistance > 0 && targetDistance > 0) {
    const ratio = Math.round((targetDistance / stopDistance) * 1000) / 1000;
    Object.assign(rr, {
      status: FINANCIAL_STATUS.VALID,
      value: ratio,
      formatted: `1:${ratio.toFixed(1)}`,
      reason: null,
    });
  } else if (configInvalid) {
    Object.assign(rr, fail(
      FINANCIAL_STATUS.INVALID_INPUT,
      validation.stopLoss.reason ?? validation.takeProfit.reason ?? "The stop loss or take profit configuration is invalid.",
    ));
  } else if (targetDistance === null) {
    Object.assign(rr, fail(
      targetLeg.result.status,
      targetLeg.result.reason ?? "A take profit is required to calculate risk-to-reward.",
    ));
  }

  if (exit !== null && entry !== null && quantity !== null && pnlRate) {
    try {
      const value = instrument.assetClass === "forex"
        ? calculateForexPnl({
          symbol: instrument.symbol,
          side,
          entryPrice: entry,
          exitPrice: exit,
          quantityLots: quantity,
          contractSize: instrument.multiplier,
          accountCurrency,
          quoteToAccountRate: pnlRate,
          fees,
        })
        : roundCurrency(genericAmount({
          instrument,
          priceDistance: side === "long" ? exit - entry : entry - exit,
          quantity,
          rate: pnlRate,
        }) - decimal(fees, "Fees"));
      Object.assign(pnl, ok(value));
      if (riskValue !== null && riskValue > 0) {
        Object.assign(rMultiple, ok(Math.round((value / riskValue) * 100) / 100));
      }
    } catch (error) {
      const status = failStatus(error);
      const reason = failReason(error);
      addReason(reason);
      Object.assign(pnl, fail(status, reason));
    }
  }

  if (balanceValid && notional.value !== null && notional.status === FINANCIAL_STATUS.VALID) {
    Object.assign(notionalExposurePercent, ok(toNumber(divide(decimal(notional.value, "Notional") * 100n, decimal(balance, "Account balance"), "Account balance"), 4)));
  } else if (balanceValid === false) {
    Object.assign(notionalExposurePercent, fail(FINANCIAL_STATUS.MISSING_DATA, "A positive account balance snapshot is required to calculate notional exposure percentage."));
  } else if (notional.status !== FINANCIAL_STATUS.VALID) {
    Object.assign(notionalExposurePercent, fail(notional.status, notional.reason));
  }

  if (balanceValid && pnl.value !== null && pnl.status === FINANCIAL_STATUS.VALID) {
    Object.assign(returnOnAccountPercent, ok(toNumber(divide(decimal(pnl.value, "P&L") * 100n, decimal(balance, "Account balance"), "Account balance"), 4)));
  } else if (balanceValid === false) {
    Object.assign(returnOnAccountPercent, fail(FINANCIAL_STATUS.MISSING_DATA, "A positive account balance snapshot is required to calculate account return."));
  } else if (pnl.status !== FINANCIAL_STATUS.VALID && exit !== null) {
    Object.assign(returnOnAccountPercent, fail(pnl.status, pnl.reason));
  }

  // Provenance for the conversion actually used, supplied by the server route
  // when the rate came from the FX provider; otherwise the engine's own source.
  const conversionSource = input.conversionSource ?? (conversion.rate !== null ? conversion.source : null);

  const status = !instrument
    ? FINANCIAL_STATUS.UNSUPPORTED_INSTRUMENT
    : configInvalid
      ? FINANCIAL_STATUS.INVALID_INPUT
      : riskAmount.status === FINANCIAL_STATUS.VALID
        ? FINANCIAL_STATUS.VALID
        : riskAmount.status === FINANCIAL_STATUS.MISSING_CONVERSION_RATE
          || riskAmount.status === FINANCIAL_STATUS.INVALID_INPUT
          || riskAmount.status === FINANCIAL_STATUS.UNSUPPORTED_INSTRUMENT
          ? riskAmount.status
          : FINANCIAL_STATUS.MISSING_DATA;

  if (status !== FINANCIAL_STATUS.VALID) {
    addReason(riskAmount.reason ?? validation.stopLoss.reason ?? validation.entry.reason ?? "The trade configuration is invalid.");
  }

  return {
    version: TRADE_FINANCIAL_VERSION,
    status,
    reason: reasons[0] ?? null,
    reasons,
    instrument,
    validation,
    distances,
    riskAmount,
    rewardAmount,
    riskPercent,
    rr,
    pnl,
    rMultiple,
    notional,
    returnOnAccountPercent,
    notionalExposurePercent,
    conversion: {
      rate: conversion.rate,
      source: conversionSource,
      timestamp: input.conversionTimestamp ?? null,
    },
    riskVerifiable: riskAmount.status === FINANCIAL_STATUS.VALID && riskPercent.status === FINANCIAL_STATUS.VALID,
    snapshot: buildSnapshot(input, instrument, {
      rate: conversion.rate,
      source: conversionSource,
      timestamp: input.conversionTimestamp ?? null,
      rates: { notional: notionalRate, risk: riskRate, reward: rewardRate, pnl: pnlRate },
    }),
  };
}

function buildSnapshot(input, instrument, conversion) {
  return {
    engine: TRADE_FINANCIAL_VERSION,
    symbol: instrument?.symbol ?? normalizeSymbol(input?.symbol),
    assetClass: instrument?.assetClass ?? null,
    side: input?.side ?? null,
    entryPrice: input?.entryPrice ?? null,
    stopLoss: input?.stopLoss ?? null,
    takeProfit: input?.takeProfit ?? null,
    exitPrice: input?.exitPrice ?? null,
    quantity: input?.quantity ?? null,
    multiplier: instrument?.multiplier ?? null,
    quantityDecimals: instrument?.quantityDecimals ?? null,
    quoteCurrency: instrument?.quoteCurrency ?? null,
    accountCurrency: normalizeCurrency(input?.accountCurrency),
    accountBalance: input?.accountBalance ?? null,
    quoteToAccountRate: conversion?.rate ?? null,
    conversionSource: conversion?.source ?? null,
    conversionTimestamp: conversion?.timestamp ?? null,
    referenceRates: conversion?.rates ?? null,
    fees: input?.fees ?? 0,
  };
}

/**
 * Realized R for a closing trade is measured against the risk snapshot stored
 * when the trade was opened. Recomputing initial risk at close time (with new
 * fees, a new balance or a new FX rate) would silently change the denominator.
 *
 * Definition: realized R = net realized P&L (gross P&L minus all fees paid,
 * including closing fees) / stored initial risk. The stored initial risk is
 * the entry-time risk amount: stop-distance loss converted to account currency
 * plus any fees supplied at entry. Closing fees are never added to that
 * denominator; they are already deducted from the numerator.
 */
export function calculateRealizedR(input) {
  const fail = (reason) => ({ status: FINANCIAL_STATUS.MISSING_DATA, value: null, reason });
  const pnl = Number(input?.pnl);
  if (input?.pnl === null || input?.pnl === undefined || !Number.isFinite(pnl)) {
    return fail("Realized P&L is unavailable, so realized R cannot be calculated.");
  }
  const risk = Number(input?.initialRisk);
  if (
    input?.initialRisk === null
    || input?.initialRisk === undefined
    || !Number.isFinite(risk)
    || risk <= 0
  ) {
    return fail("This trade has no verified initial risk snapshot, so realized R cannot be calculated.");
  }
  if (input?.initialRiskStatus && input.initialRiskStatus !== FINANCIAL_STATUS.VALID) {
    return fail("The stored initial risk snapshot was not verified, so realized R cannot be calculated.");
  }
  return {
    status: FINANCIAL_STATUS.VALID,
    value: Math.round((pnl / risk) * 100) / 100,
    reason: null,
  };
}

/**
 * Value a price movement in the account currency using the engine's own
 * instrument resolution, conversion policy and fixed-point arithmetic.
 *
 * This is a composition primitive for callers that must size a position
 * before they know the final quantity (for example the trade calculator):
 * calling `evaluateTradeFinancials` with a guessed quantity cannot produce
 * the per-unit risk required to derive that quantity. It applies exactly the
 * same conversion rules as `evaluateTradeFinancials` and never invents a rate.
 *
 * `priceDistance` must be zero or positive and already directionally valid.
 * `valueScaled` is the fixed-point (SCALE = 10^12) amount, used by callers that
 * need rounding-safe arithmetic; `value` is its 8-decimal display value.
 */
export function evaluatePriceMove({
  symbol,
  priceDistance,
  quantity = 1,
  referencePrice = null,
  accountCurrency,
  quoteToAccountRate = null,
  contractSize = undefined,
  instrumentSpec = undefined,
}) {
  try {
    const instrument = resolveInstrument(symbol, { ...(instrumentSpec ?? {}), contractSize });
    const account = normalizeCurrency(accountCurrency);
    if (!account) {
      throw new FinancialError(FINANCIAL_STATUS.INVALID_INPUT, "A three-letter account currency is required.");
    }
    const distance = Number(priceDistance);
    if (!Number.isFinite(distance) || distance < 0) {
      throw new FinancialError(FINANCIAL_STATUS.INVALID_INPUT, "Price distance must be zero or greater.");
    }
    const qty = Number(quantity);
    if (!Number.isFinite(qty) || qty <= 0) {
      throw new FinancialError(FINANCIAL_STATUS.INVALID_INPUT, "Position size must be greater than zero.");
    }
    const conversion = conversionRate({
      instrument,
      accountCurrency: account,
      referencePrice,
      quoteToAccountRate,
    });
    const amount = genericAmount({
      instrument,
      priceDistance: distance,
      quantity: qty,
      rate: conversion.rate,
    });
    return {
      status: FINANCIAL_STATUS.VALID,
      value: toNumber(amount, 8),
      valueScaled: amount,
      rate: conversion.rate,
      source: conversion.source,
      reason: null,
    };
  } catch (error) {
    return {
      status: failStatus(error),
      value: null,
      valueScaled: null,
      rate: null,
      source: null,
      reason: failReason(error),
    };
  }
}

/** Human-readable one-liner for a calculation result. */
export function describeFinancialStatus(result) {
  if (!result) return "Financials were not evaluated.";
  if (result.status === FINANCIAL_STATUS.VALID) return "Financials verified.";
  return result.reason ?? result.reasons?.[0] ?? "Financials could not be verified.";
}
