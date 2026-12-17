/**
 * Header trade-calculator engine (decision support only).
 *
 * This module composes the existing authoritative trade financial engine
 * (`trade-financials.mjs`), fixed-point money primitives (`money.mjs`) and
 * FX freshness rules (`fx-conversion.mjs`). It never creates trades and never
 * authorises one: the server-side rule engine remains the final authority.
 *
 * Position sizing order:
 *   1. effective risk budget = min(requested, account per-trade risk, active
 *      risk_per_trade rules, remaining daily loss, remaining drawdown,
 *      remaining open-exposure capacity, any server-governance risk cap)
 *   2. per-unit loss = stop-distance loss + per-unit costs (spread, slippage,
 *      per-unit commission) in the account currency, valued by the shared
 *      engine conversion policy
 *   3. raw quantity = (budget - fixed commission) / per-unit loss
 *   4. allowed quantity = floor(raw quantity / increment) * increment, capped
 *      by active position_size rules and trusted instrument limits
 *   5. the final engine evaluation is re-checked and, if rounding or fee
 *      rounding would exceed the budget, quantity is reduced until actual
 *      engine risk is within the budget.
 */

import {
  FINANCIAL_STATUS,
  evaluatePriceMove,
  evaluateTradeFinancials,
  resolveInstrument,
} from "./trade-financials.mjs";
import { SCALE, decimal, divide, multiply, roundCurrency, roundRiskUp, toNumber } from "./money.mjs";
import { assessRateFreshness } from "./fx-conversion.mjs";

export const SPEC_QUALITY = Object.freeze({
  VERIFIED: "VERIFIED",
  ESTIMATED: "ESTIMATED",
  UNKNOWN: "UNKNOWN",
  UNSUPPORTED: "UNSUPPORTED",
});

const CATEGORY_BY_ASSET_CLASS = Object.freeze({
  forex: "forex",
  stock: "stocks",
  futures: "futures",
  crypto: "crypto",
});

const CURRENCY = /^[A-Z]{3}$/;
const MICRO = 10_000_000_000n; // 1 cent in SCALE = 10^12 fixed-point units

function normalizeCurrency(value) {
  const currency = String(value ?? "").trim().toUpperCase();
  return CURRENCY.test(currency) ? currency : null;
}

function normalizeSymbol(value) {
  return String(value ?? "").trim().toUpperCase().replace(/\s+/g, "").replace(/=F$/, "");
}

function issue(issues, code, field, severity, message) {
  issues.push({ code, field, severity, message });
}

function activeRules(rules) {
  if (!Array.isArray(rules)) return [];
  return rules.filter((rule) => rule && rule.isActive);
}

function metricOf(rule) {
  return String(rule?.condition ?? "").trim().toLowerCase();
}

function thresholdNumber(rule) {
  const raw = rule?.thresholdValue;
  const value = typeof raw === "string" ? raw.trim() : raw;
  if (value === null || value === undefined || value === "") return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function readPositivePrice(value, label, field, missingCode, issues) {
  if (value === null || value === undefined || (typeof value === "string" && value.trim() === "")) {
    issue(issues, missingCode, field, "error", `${label} is required.`);
    return null;
  }
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) {
    issue(issues, "INVALID_PRICE", field, "error", `${label} must be a finite number.`);
    return null;
  }
  if (parsed <= 0) {
    issue(issues, "INVALID_PRICE", field, "error", `${label} must be greater than zero.`);
    return null;
  }
  return parsed;
}

function readNonNegative(value, label, field, issues) {
  if (value === null || value === undefined || value === "") return 0;
  const parsed = Number(value);
  if (!Number.isFinite(parsed) || parsed < 0) {
    issue(issues, "INVALID_COST", field, "error", `${label} must be zero or greater.`);
    return null;
  }
  return parsed;
}

function parseInstrumentList(value) {
  if (Array.isArray(value)) {
    return value.map((entry) => normalizeSymbol(entry)).filter(Boolean);
  }
  if (typeof value === "string") {
    const text = value.trim();
    if (!text) return [];
    try {
      const parsed = JSON.parse(text);
      if (Array.isArray(parsed)) {
        return parsed.map((entry) => normalizeSymbol(entry)).filter(Boolean);
      }
    } catch {
      // Fall through to a plain comma/space separated list.
    }
    return text.split(/[\s,]+/).map((entry) => normalizeSymbol(entry)).filter(Boolean);
  }
  return [];
}

/**
 * Resolve the instrument (without inventing missing specifications) and map it
 * to one of the calculator's supported categories.
 */
export function getCalculatorInstrument({ symbol, instrumentSpec, contractSize } = {}) {
  const cleaned = normalizeSymbol(symbol);
  if (!cleaned) {
    return { status: "MISSING_SYMBOL", category: null, instrument: null, reason: "An instrument symbol is required." };
  }
  try {
    const instrument = resolveInstrument(cleaned, { ...(instrumentSpec ?? {}), contractSize });
    const category = CATEGORY_BY_ASSET_CLASS[instrument.assetClass] ?? null;
    if (!category) {
      return {
        status: "UNSUPPORTED",
        category: null,
        instrument,
        reason: `${instrument.symbol} is a ${instrument.assetClass} instrument; the calculator supports Forex, stocks, futures and crypto.`,
      };
    }
    return { status: "OK", category, instrument, reason: null };
  } catch (error) {
    const financialStatus = error?.financialStatus ?? FINANCIAL_STATUS.INVALID_INPUT;
    return {
      status: financialStatus === FINANCIAL_STATUS.MISSING_DATA ? "MISSING_SYMBOL" : "UNSUPPORTED",
      category: null,
      instrument: null,
      reason: error instanceof Error ? error.message : "The instrument specification could not be resolved.",
    };
  }
}

/**
 * Report whether a quote currency must be converted to the account currency by
 * an external, freshness-validated FX source. Same-currency and Forex
 * account-base pairs convert inside the authoritative engine from the price.
 */
export function getConversionRequirement({ symbol, accountCurrency, instrumentSpec, contractSize } = {}) {
  const info = getCalculatorInstrument({ symbol, instrumentSpec, contractSize });
  if (!info.instrument) {
    return { required: false, from: null, to: null, instrument: null, category: null, reason: info.reason };
  }
  const account = normalizeCurrency(accountCurrency);
  if (!account) {
    return {
      required: false,
      from: info.instrument.quoteCurrency,
      to: null,
      instrument: info.instrument,
      category: info.category,
      reason: "A three-letter account currency is required.",
    };
  }
  const required = info.instrument.quoteCurrency !== account
    && !(info.instrument.assetClass === "forex" && info.instrument.baseCurrency === account);
  return {
    required,
    from: info.instrument.quoteCurrency,
    to: account,
    instrument: info.instrument,
    category: info.category,
    reason: null,
  };
}

function resolveQuantityPolicy({ instrument, spec, rules, issues }) {
  const overrides = spec && typeof spec === "object" ? spec : {};
  const hasQuantityDecimals = Object.prototype.hasOwnProperty.call(overrides, "quantityDecimals");
  let decimals = hasQuantityDecimals ? overrides.quantityDecimals : instrument.quantityDecimals;
  if (decimals !== null && decimals !== undefined) {
    if (!Number.isInteger(decimals) || decimals < 0 || decimals > 12) {
      issue(
        issues,
        "INVALID_QUANTITY_INCREMENT",
        "instrument",
        "error",
        `${instrument.symbol} quantity precision must be an integer between 0 and 12.`,
      );
      return null;
    }
  } else {
    decimals = null;
  }

  let stepScaled;
  let stepDecimals;
  let source;
  let specQuality;
  const incrementRaw = overrides.quantityIncrement;
  if (incrementRaw !== undefined && incrementRaw !== null && incrementRaw !== "") {
    let step;
    try {
      step = decimal(incrementRaw, "Quantity increment");
    } catch {
      issue(issues, "INVALID_QUANTITY_INCREMENT", "instrument", "error", "The quantity increment must be a finite decimal greater than zero.");
      return null;
    }
    if (step <= 0n) {
      issue(issues, "INVALID_QUANTITY_INCREMENT", "instrument", "error", "The quantity increment must be greater than zero.");
      return null;
    }
    stepDecimals = null;
    for (let places = 0; places <= 12; places += 1) {
      if (step % 10n ** BigInt(12 - places) === 0n) {
        stepDecimals = places;
        break;
      }
    }
    if (stepDecimals === null) {
      issue(issues, "INVALID_QUANTITY_INCREMENT", "instrument", "error", "The quantity increment has unsupported precision.");
      return null;
    }
    if (decimals !== null && stepDecimals > decimals) {
      issue(
        issues,
        "INVALID_QUANTITY_INCREMENT",
        "instrument",
        "error",
        `${instrument.symbol} permits at most ${decimals} decimal place${decimals === 1 ? "" : "s"} of quantity, but the increment ${incrementRaw} requires ${stepDecimals}.`,
      );
      return null;
    }
    stepScaled = step;
    source = "trusted_override";
    specQuality = SPEC_QUALITY.VERIFIED;
  } else if (decimals !== null) {
    stepScaled = decimal(`1e-${decimals}`);
    stepDecimals = decimals;
    source = "instrument_spec";
    specQuality = SPEC_QUALITY.VERIFIED;
  } else {
    stepScaled = decimal("1e-8");
    stepDecimals = 8;
    source = "unspecified_floor";
    specQuality = SPEC_QUALITY.UNKNOWN;
    issue(
      issues,
      "QUANTITY_INCREMENT_UNSPECIFIED",
      "instrument",
      "info",
      `${instrument.symbol} has no verified broker quantity increment, min/max quantity, or margin specification; quantity is floored at 8 decimal places and is not broker-verified.`,
    );
  }

  const readLimit = (value, label) => {
    if (value === undefined || value === null || value === "") return null;
    let parsed;
    try {
      parsed = decimal(value, label);
    } catch {
      issue(issues, "INVALID_QUANTITY_LIMIT", "instrument", "error", `${label} must be a finite decimal greater than zero.`);
      return undefined;
    }
    if (parsed <= 0n) {
      issue(issues, "INVALID_QUANTITY_LIMIT", "instrument", "error", `${label} must be greater than zero.`);
      return undefined;
    }
    return parsed;
  };

  const minScaled = readLimit(overrides.quantityMin, "Minimum quantity");
  if (minScaled === undefined) return null;
  const maxScaled = readLimit(overrides.quantityMax, "Maximum quantity");
  if (maxScaled === undefined) return null;
  if (minScaled !== null && maxScaled !== null && minScaled > maxScaled) {
    issue(issues, "INVALID_QUANTITY_LIMIT", "instrument", "error", "The minimum quantity cannot exceed the maximum quantity.");
    return null;
  }

  let maxSteps = maxScaled === null ? null : maxScaled / stepScaled;
  let maxLabel = maxScaled === null ? null : "Instrument maximum quantity";
  let maxRuleId = null;
  for (const rule of rules) {
    if (metricOf(rule) !== "position_size") continue;
    const op = String(rule.comparisonOperator ?? "");
    if (op !== ">" && op !== ">=") continue;
    const threshold = thresholdNumber(rule);
    if (threshold === null || threshold < 0) continue;
    let thresholdScaled;
    try {
      thresholdScaled = decimal(threshold, "Position size threshold");
    } catch {
      continue;
    }
    let capSteps;
    if (op === ">") {
      capSteps = thresholdScaled / stepScaled;
    } else {
      capSteps = thresholdScaled > 0n ? (thresholdScaled - 1n) / stepScaled : 0n;
    }
    if (maxSteps === null || capSteps < maxSteps) {
      maxSteps = capSteps;
      maxLabel = rule.ruleName ? `Rule: ${rule.ruleName}` : "Position size rule";
      maxRuleId = rule.id ?? null;
    }
  }

  return {
    stepScaled,
    stepNumber: toNumber(stepScaled, stepDecimals),
    stepDecimals,
    source,
    specQuality,
    minScaled,
    maxScaled,
    maxSteps,
    maxLabel,
    maxRuleId,
    decimals,
  };
}

function finalizeStatus(result, issues) {
  const errors = issues.filter((item) => item.severity === "error");
  if (errors.length === 0) {
    result.status = result.financial?.status === FINANCIAL_STATUS.VALID
      && result.allowedQuantity !== null
      && result.allowedQuantity > 0
      ? "OK"
      : "INVALID_INPUT";
    return result;
  }
  const unverified = errors.some((item) => [
    "CONVERSION_PENDING",
    "CONVERSION_MISSING",
    "CONVERSION_STALE",
    "CONVERSION_INVALID",
    "CONVERSION_UNVERIFIED",
    "ACCOUNT_CAPACITY_UNAVAILABLE",
    "OPEN_EXPOSURE_UNAVAILABLE",
    "OPEN_EXPOSURE_UNVERIFIED",
    "RULES_UNAVAILABLE",
    "RISK_RULE_REQUIRED",
  ].includes(item.code));
  result.status = result.statusOverride
    ?? (unverified ? "UNVERIFIED" : errors.some((item) => item.code === "UNSUPPORTED_INSTRUMENT")
      ? "UNSUPPORTED_INSTRUMENT"
      : "INVALID_INPUT");
  return result;
}

export function calculateTrade(input = {}) {
  const issues = [];
  const source = input && typeof input === "object" ? input : {};
  const account = source.account && typeof source.account === "object" ? source.account : {};
  const accountCurrency = normalizeCurrency(account.currency);
  const side = source.side === "long" || source.side === "short" ? source.side : null;
  const instrumentInfo = getCalculatorInstrument({
    symbol: source.symbol,
    instrumentSpec: source.instrumentSpec,
    contractSize: source.contractSize,
  });
  const instrument = instrumentInfo.instrument;
  const category = instrumentInfo.category;

  const result = {
    status: "INVALID_INPUT",
    statusOverride: null,
    issues,
    side,
    category,
    instrument,
    specQuality: instrumentInfo.status === "OK" ? SPEC_QUALITY.UNKNOWN : SPEC_QUALITY.UNSUPPORTED,
    distances: null,
    forex: null,
    stocks: null,
    futures: null,
    crypto: null,
    rawQuantity: null,
    allowedQuantity: null,
    quantityStep: null,
    quantityDecimals: null,
    quantityPolicy: null,
    riskBudget: null,
    actualRisk: null,
    actualRiskPercent: null,
    grossReward: null,
    estimatedFees: null,
    netReward: null,
    grossRr: null,
    netRr: null,
    margin: {
      status: "unavailable",
      value: null,
      reason: "No reliable margin or leverage specification is stored for this instrument.",
    },
    breakEven: { status: "unavailable", value: null, reason: null },
    costs: null,
    exposureTransparency: null,
    financial: null,
    engineStatus: null,
    conversion: {
      required: false,
      status: "NOT_REQUIRED",
      rate: null,
      source: null,
      timestamp: null,
      reason: null,
    },
    values: {
      actualRisk: "unavailable",
      actualRiskPercent: "unavailable",
      grossReward: "unavailable",
      estimatedFees: "unavailable",
      netReward: "unavailable",
      grossRr: "unavailable",
      netRr: "unavailable",
      margin: "unavailable",
      breakEven: "unavailable",
      riskBudget: "estimated",
      quantities: "unavailable",
      distances: "unavailable",
    },
  };

  try {
    if (!side) {
      issue(issues, "INVALID_SIDE", "side", "error", "Trade direction must be long or short.");
    }
    if (instrumentInfo.status !== "OK") {
      issue(
        issues,
        instrumentInfo.status === "MISSING_SYMBOL" ? "MISSING_INSTRUMENT" : "UNSUPPORTED_INSTRUMENT",
        "instrument",
        "error",
        instrumentInfo.reason ?? "The selected instrument is not supported.",
      );
      result.statusOverride = instrumentInfo.status === "UNSUPPORTED" ? "UNSUPPORTED_INSTRUMENT" : null;
      return finalizeStatus(result, issues);
    }

    const entry = readPositivePrice(source.entryPrice, "Entry price", "entryPrice", "MISSING_ENTRY", issues);
    const stop = readPositivePrice(source.stopLoss ?? source.stopLossPrice, "Stop loss", "stopLoss", "MISSING_STOP_LOSS", issues);
    const target = readPositivePrice(source.takeProfit ?? source.takeProfitPrice, "Take profit", "takeProfit", "MISSING_TAKE_PROFIT", issues);

    // Directional validation is explicit comparison. Math.abs() is never used
    // to make a reversed stop/target look valid.
    if (side && entry !== null && stop !== null) {
      if (side === "long" && stop >= entry) {
        issue(issues, "STOP_DIRECTION", "stopLoss", "error", `For a long position, stop loss ${stop} must be below entry ${entry}.`);
      }
      if (side === "short" && stop <= entry) {
        issue(issues, "STOP_DIRECTION", "stopLoss", "error", `For a short position, stop loss ${stop} must be above entry ${entry}.`);
      }
    }
    if (side && entry !== null && target !== null) {
      if (side === "long" && target <= entry) {
        issue(issues, "TARGET_DIRECTION", "takeProfit", "error", `For a long position, take profit ${target} must be above entry ${entry}.`);
      }
      if (side === "short" && target >= entry) {
        issue(issues, "TARGET_DIRECTION", "takeProfit", "error", `For a short position, take profit ${target} must be below entry ${entry}.`);
      }
    }

    if (!accountCurrency) {
      issue(issues, "INVALID_ACCOUNT_CURRENCY", "account", "error", "A three-letter account currency is required.");
    }
    const rawBalance = Number(account.currentBalance);
    const balance = Number.isFinite(rawBalance) && rawBalance > 0 ? rawBalance : null;
    if (balance === null) {
      issue(issues, "INVALID_ACCOUNT_BALANCE", "account", "error", "A positive account balance is required for position sizing.");
    }
    if (account.status !== undefined && account.status !== null && String(account.status).toLowerCase() !== "active") {
      issue(
        issues,
        "ACCOUNT_NOT_ACTIVE",
        "account",
        "error",
        `Account status is ${String(account.status)}; new trades are not permitted on an inactive account.`,
      );
    }

    // Rules and instrument permission (mirrors the server's active-rule check).
    const rules = activeRules(source.rules);
    if (rules.length === 0) {
      issue(
        issues,
        "RULES_UNAVAILABLE",
        "account",
        "error",
        "No active rule set is configured. This account cannot be sized safely until guardrails are enabled.",
      );
    } else if (!rules.some((rule) => metricOf(rule) === "risk_per_trade")) {
      issue(
        issues,
        "RISK_RULE_REQUIRED",
        "account",
        "error",
        "An active risk_per_trade rule is required before a position can be sized.",
      );
    }
    const actualSymbol = instrument.symbol;
    for (const rule of rules) {
      const metric = metricOf(rule);
      if (metric !== "instrument" && metric !== "symbol") continue;
      const op = String(rule.comparisonOperator ?? "");
      if (op !== "IN" && op !== "NOT_IN") continue;
      const list = parseInstrumentList(rule.thresholdValue);
      const included = list.includes(actualSymbol);
      const permitted = op === "IN" ? included : !included;
      if (!permitted) {
        issue(
          issues,
          "INSTRUMENT_NOT_PERMITTED",
          "instrument",
          "error",
          `Rule "${rule.ruleName ?? "Instrument restriction"}" does not permit ${actualSymbol} (${op} ${JSON.stringify(rule.thresholdValue)}).`,
        );
      }
    }

    // Conversion provenance/freshness. Same-currency and Forex account-base
    // pairs are converted inside the engine; everything else needs a trusted
    // provider rate with a fresh timestamp.
    const conversionRequirement = getConversionRequirement({
      symbol: source.symbol,
      accountCurrency: accountCurrency ?? "",
      instrumentSpec: source.instrumentSpec,
      contractSize: source.contractSize,
    });
    result.conversion.required = conversionRequirement.required;
    let quoteRate = null;
    let conversionSource = null;
    let conversionTimestamp = null;
    if (conversionRequirement.required) {
      const supplied = source.conversion && typeof source.conversion === "object" ? source.conversion : null;
      result.conversion.status = supplied?.status ?? "MISSING_RATE";
      if (!supplied) {
        result.conversion.status = "MISSING_RATE";
        issue(
          issues,
          "CONVERSION_MISSING",
          "conversion",
          "error",
          `A verified ${conversionRequirement.from}-to-${conversionRequirement.to} conversion rate is required.`,
        );
      } else if (supplied.status === "LOADING" || supplied.status === "PENDING") {
        result.conversion.status = "LOADING";
        issue(
          issues,
          "CONVERSION_PENDING",
          "conversion",
          "error",
          `Waiting for a verified ${conversionRequirement.from}-to-${conversionRequirement.to} conversion rate.`,
        );
      } else if (supplied.status !== "VALID") {
        const stale = supplied.status === "STALE_RATE" || supplied.status === "STALE";
        result.conversion.reason = supplied.reason ?? null;
        issue(
          issues,
          stale ? "CONVERSION_STALE" : "CONVERSION_MISSING",
          "conversion",
          "error",
          supplied.reason
            ?? `A verified ${conversionRequirement.from}-to-${conversionRequirement.to} conversion rate is unavailable.`,
        );
      } else {
        const rate = Number(supplied.rate);
        if (!Number.isFinite(rate) || rate <= 0) {
          result.conversion.status = "MISSING_RATE";
          issue(
            issues,
            "CONVERSION_INVALID",
            "conversion",
            "error",
            `The supplied ${conversionRequirement.from}-to-${conversionRequirement.to} conversion rate is not a positive finite number.`,
          );
        } else if (!supplied.source) {
          result.conversion.status = "UNVERIFIED";
          issue(
            issues,
            "CONVERSION_UNVERIFIED",
            "conversion",
            "error",
            "The conversion rate has no verified source, so it cannot be trusted.",
          );
        } else {
          const freshness = assessRateFreshness({
            timestamp: supplied.timestamp,
            now: source.now ?? new Date(),
          });
          if (!freshness.ok) {
            result.conversion.status = "STALE_RATE";
            result.conversion.reason = freshness.reason;
            issue(
              issues,
              "CONVERSION_STALE",
              "conversion",
              "error",
              freshness.reason ?? "The conversion rate is stale.",
            );
          } else {
            quoteRate = rate;
            conversionSource = supplied.source;
            conversionTimestamp = supplied.timestamp;
            result.conversion.status = "VALID";
            result.conversion.rate = rate;
            result.conversion.source = supplied.source;
            result.conversion.timestamp = supplied.timestamp;
          }
        }
      }
    }

    const costFieldsValid = entry !== null && stop !== null && target !== null;
    const prePriceIssuesBeforeEngine = issues.some((item) =>
      ["MISSING_ENTRY", "MISSING_STOP_LOSS", "MISSING_TAKE_PROFIT", "INVALID_PRICE", "STOP_DIRECTION", "TARGET_DIRECTION"]
        .includes(item.code));
    let pre = null;
    if (side && costFieldsValid && !prePriceIssuesBeforeEngine) {
      pre = evaluateTradeFinancials({
        symbol: source.symbol,
        side,
        entryPrice: entry,
        stopLoss: stop,
        takeProfit: target,
        quantity: 1,
        contractSize: source.contractSize,
        accountCurrency: accountCurrency ?? "",
        accountBalance: balance,
        quoteToAccountRate: quoteRate,
        conversionSource,
        conversionTimestamp,
        fees: 0,
        instrumentSpec: source.instrumentSpec,
        exitPrice: null,
      });
      const addLegIssue = (field, leg, label) => {
        if (!leg || leg.ok) return;
        if (issues.some((item) => item.field === field)) return;
        issue(issues, "INVALID_PRICE", field, "error", leg.reason ?? `${label} is invalid.`);
      };
      addLegIssue("entryPrice", pre.validation.entry, "Entry price");
      addLegIssue("stopLoss", pre.validation.stopLoss, "Stop loss");
      addLegIssue("takeProfit", pre.validation.takeProfit, "Take profit");
    }

    const legsValid = Boolean(
      pre
      && pre.validation.entry.ok
      && pre.validation.stopLoss.ok
      && pre.validation.takeProfit.ok
      && pre.distances.stop !== null
      && pre.distances.target !== null
      && pre.distances.stop > 0
      && pre.distances.target > 0,
    );

    if (legsValid) {
      result.distances = {
        unit: pre.distances.unit,
        pipSize: pre.distances.pipSize,
        stop: pre.distances.stop,
        target: pre.distances.target,
        stopUnits: pre.distances.stopUnits,
        targetUnits: pre.distances.targetUnits,
      };
      result.values.distances = "calculated";

      const percentMove = (distance) => toNumber(
        divide(multiply(decimal(distance, "Price distance"), decimal(100, "Percent")), decimal(entry, "Entry price"), "Entry price"),
        4,
      );
      const priceMoveValue = (priceDistance, referencePrice) => evaluatePriceMove({
        symbol: source.symbol,
        priceDistance,
        quantity: 1,
        referencePrice,
        accountCurrency: accountCurrency ?? "",
        quoteToAccountRate: quoteRate,
        contractSize: source.contractSize,
        instrumentSpec: source.instrumentSpec,
      });

      if (category === "forex") {
        const pipValueResult = priceMoveValue(instrument.tickSize, entry);
        result.forex = {
          stopPips: pre.distances.stopUnits,
          targetPips: pre.distances.targetUnits,
          pipSize: instrument.tickSize,
          pipValue: pipValueResult.status === FINANCIAL_STATUS.VALID ? pipValueResult.value : null,
          pipValueReason: pipValueResult.status === FINANCIAL_STATUS.VALID ? null : pipValueResult.reason,
        };
      } else if (category === "stocks") {
        result.stocks = {
          stopPoints: pre.distances.stop,
          targetPoints: pre.distances.target,
          stopPercent: percentMove(pre.distances.stop),
          targetPercent: percentMove(pre.distances.target),
        };
      } else if (category === "futures") {
        const tickValueResult = priceMoveValue(instrument.tickSize, entry);
        result.futures = {
          tickSize: instrument.tickSize,
          stopTicks: pre.distances.stopUnits,
          targetTicks: pre.distances.targetUnits,
          stopPoints: pre.distances.stop,
          targetPoints: pre.distances.target,
          tickValue: tickValueResult.status === FINANCIAL_STATUS.VALID ? tickValueResult.value : null,
          tickValueReason: tickValueResult.status === FINANCIAL_STATUS.VALID ? null : tickValueResult.reason,
        };
      } else if (category === "crypto") {
        result.crypto = {
          stopPriceMove: pre.distances.stop,
          targetPriceMove: pre.distances.target,
          stopPercent: percentMove(pre.distances.stop),
          targetPercent: percentMove(pre.distances.target),
        };
      }
    }

    // Costs (all optional). They are user assumptions, never market-verified.
    const commission = readNonNegative(source.commission, "Commission", "commission", issues);
    const commissionPerUnit = readNonNegative(source.commissionPerUnit, "Commission per unit", "commissionPerUnit", issues);
    const spread = readNonNegative(source.spread, "Spread", "spread", issues);
    const slippage = readNonNegative(source.slippage, "Slippage", "slippage", issues);

    const riskMode = source.riskMode === "amount" ? "amount" : "percent";
    let requestedAmount = null;
    let requestedPercentValue = null;
    if (riskMode === "percent") {
      const rawPercent = Number(source.riskPercent);
      if (source.riskPercent === null || source.riskPercent === undefined || source.riskPercent === "" || !Number.isFinite(rawPercent) || rawPercent <= 0) {
        issue(issues, "INVALID_REQUESTED_RISK", "risk", "error", "Risk percentage must be a finite number greater than zero.");
      } else {
        if (balance !== null) {
          requestedAmount = divide(multiply(decimal(balance), decimal(rawPercent)), decimal(100), "Account balance");
          requestedPercentValue = toNumber(divide(requestedAmount * 100n, decimal(balance), "Account balance"), 4);
        }
      }
    } else {
      const rawAmount = Number(source.riskAmount);
      if (source.riskAmount === null || source.riskAmount === undefined || source.riskAmount === "" || !Number.isFinite(rawAmount) || rawAmount <= 0) {
        issue(issues, "INVALID_REQUESTED_RISK", "risk", "error", "Risk amount must be a finite number greater than zero.");
      } else {
        requestedAmount = decimal(rawAmount);
        if (balance !== null) {
          requestedPercentValue = toNumber(divide(requestedAmount * 100n, decimal(balance), "Account balance"), 4);
        }
      }
    }

    // Any input/validation error before sizing stops here; distances and
    // price-movement values above remain visible with unavailable money values.
    if (issues.some((item) => item.severity === "error")) {
      return finalizeStatus(result, issues);
    }

    // Risk budget and caps.
    const balanceDec = decimal(balance, "Account balance");
    const caps = [];
    const pushCap = ({ key, label, amountScaled, percentScaled, ruleId = null }) => {
      let pctScaled = percentScaled;
      if (pctScaled === undefined || pctScaled === null) {
        pctScaled = divide(amountScaled * 100n, balanceDec, "Account balance");
      }
      caps.push({
        key,
        label,
        ruleId,
        amountScaled,
        amount: toNumber(amountScaled, 2),
        percent: toNumber(pctScaled, 4),
        limiting: false,
      });
    };
    const percentToAmount = (percentValue) => divide(
      multiply(balanceDec, decimal(percentValue, "Risk percentage")),
      decimal(100, "Percent"),
      "Account balance",
    );

    const configuredPercent = Number(account.riskPerTradePercent);
    if (!Number.isFinite(configuredPercent) || configuredPercent <= 0) {
      issue(
        issues,
        "INVALID_ACCOUNT_RISK_CONFIG",
        "account",
        "error",
        "The account per-trade risk percentage is missing or invalid, so permitted risk cannot be determined.",
      );
    } else {
      const configuredDec = decimal(configuredPercent, "Account risk percentage");
      pushCap({
        key: "configured_per_trade",
        label: `Account per-trade risk (${configuredPercent}%)`,
        amountScaled: percentToAmount(configuredPercent),
        percentScaled: configuredDec,
      });
    }

    for (const rule of rules) {
      if (metricOf(rule) !== "risk_per_trade") continue;
      const op = String(rule.comparisonOperator ?? "");
      if (op !== ">" && op !== ">=") continue;
      const threshold = thresholdNumber(rule);
      if (threshold === null || threshold < 0) continue;
      const permittedPercent = op === ">=" ? Math.max(0, threshold - 0.0001) : threshold;
      const permittedDec = decimal(permittedPercent, "Rule risk threshold");
      pushCap({
        key: `rule:${rule.id ?? "risk_per_trade"}:risk_per_trade`,
        label: `Rule: ${rule.ruleName ?? "Risk per trade"}`,
        amountScaled: percentToAmount(permittedPercent),
        percentScaled: permittedDec,
        ruleId: rule.id ?? null,
      });
    }

    const metrics = account.metrics && typeof account.metrics === "object" ? account.metrics : null;
    const dailyRaw = metrics ? Number(metrics.dailyLossRemaining) : NaN;
    const drawdownRaw = metrics ? Number(metrics.drawdownRemaining) : NaN;
    let capacityAvailable = Number.isFinite(dailyRaw) && Number.isFinite(drawdownRaw);
    if (!capacityAvailable) {
      issue(
        issues,
        "ACCOUNT_CAPACITY_UNAVAILABLE",
        "account",
        "error",
        "Remaining daily-loss and drawdown capacity are required to verify the risk budget.",
      );
    } else {
      const dailyRemaining = dailyRaw > 0 ? decimal(dailyRaw, "Remaining daily loss") : 0n;
      const drawdownRemaining = drawdownRaw > 0 ? decimal(drawdownRaw, "Remaining drawdown") : 0n;
      pushCap({ key: "daily_loss_remaining", label: "Remaining daily loss capacity", amountScaled: dailyRemaining });
      pushCap({ key: "drawdown_remaining", label: "Remaining overall drawdown capacity", amountScaled: drawdownRemaining });

      const exposure = source.openExposure;
      if (exposure === null || exposure === undefined) {
        capacityAvailable = false;
        issue(
          issues,
          "OPEN_EXPOSURE_UNAVAILABLE",
          "account",
          "error",
          "Open exposure has not been loaded, so remaining portfolio capacity cannot be verified.",
        );
      } else {
        const totalRisk = Number(exposure.totalRiskAmount);
        const unverifiedCount = exposure.unverifiedCount === undefined ? 0 : Number(exposure.unverifiedCount);
        if (!Number.isFinite(totalRisk) || totalRisk < 0 || !Number.isFinite(unverifiedCount) || unverifiedCount < 0) {
          capacityAvailable = false;
          issue(
            issues,
            "OPEN_EXPOSURE_UNAVAILABLE",
            "account",
            "error",
            "Open exposure data is invalid, so remaining portfolio capacity cannot be verified.",
          );
        } else if (unverifiedCount > 0) {
          capacityAvailable = false;
          issue(
            issues,
            "OPEN_EXPOSURE_UNVERIFIED",
            "account",
            "error",
            `${unverifiedCount} open trade${unverifiedCount === 1 ? "" : "s"} lack a verified risk amount, so open exposure cannot be verified.`,
          );
        } else {
          const openRisk = decimal(totalRisk, "Open risk");
          const remaining = drawdownRemaining - openRisk;
          pushCap({
            key: "open_exposure",
            label: "Remaining open-trade risk capacity (recorded open trades only)",
            amountScaled: remaining > 0n ? remaining : 0n,
          });
          result.exposureTransparency = {
            source: exposure.source ?? "open_trades.risk_amount",
            tradesCount: exposure.tradesCount ?? null,
            unverifiedCount,
            totalRiskAmount: totalRisk,
            includes: ["recorded_open_trades"],
            excludes: ["pending_orders", "external_broker_positions", "unrealized_pnl_fluctuations"],
          };
        }
      }
    }

    if (Array.isArray(source.governanceRiskCaps)) {
      for (const extra of source.governanceRiskCaps) {
        if (!extra || typeof extra !== "object") continue;
        let amountScaled = null;
        const extraPercent = extra.percent === null || extra.percent === undefined ? null : Number(extra.percent);
        const extraAmount = extra.amount === null || extra.amount === undefined ? null : Number(extra.amount);
        if (extraPercent !== null && Number.isFinite(extraPercent) && extraPercent >= 0) {
          amountScaled = percentToAmount(extraPercent);
        }
        if (extraAmount !== null && Number.isFinite(extraAmount) && extraAmount >= 0) {
          const amount = decimal(extraAmount, "Governance risk amount");
          if (amountScaled === null || amount < amountScaled) amountScaled = amount;
        }
        if (amountScaled !== null) {
          pushCap({
            key: `governance:${extra.ruleId ?? extra.label ?? "risk"}`,
            label: `Governance: ${extra.label ?? "Risk limit"}`,
            amountScaled,
            ruleId: extra.ruleId ?? null,
          });
        }
      }
    }

    if (issues.some((item) => item.severity === "error")) {
      return finalizeStatus(result, issues);
    }

    let permittedCap = null;
    for (const cap of caps) {
      if (permittedCap === null || cap.amountScaled < permittedCap.amountScaled) permittedCap = cap;
    }
    const permittedAmount = permittedCap.amountScaled;
    const effectiveAmount = requestedAmount < permittedAmount ? requestedAmount : permittedAmount;
    const requestedIsLimiting = requestedAmount <= permittedAmount;
    const limitingCap = requestedIsLimiting
      ? { key: "requested", label: "Requested risk", ruleId: null }
      : permittedCap;
    const manualOverrideBlocked = requestedAmount > permittedAmount;
    const permittedPercent = toNumber(divide(permittedAmount * 100n, balanceDec, "Account balance"), 4);
    const effectivePercent = toNumber(divide(effectiveAmount * 100n, balanceDec, "Account balance"), 4);
    for (const cap of caps) {
      cap.limiting = cap === permittedCap;
    }
    result.riskBudget = {
      requested: {
        mode: riskMode,
        percent: requestedPercentValue,
        amount: toNumber(requestedAmount, 2),
        permitted: !manualOverrideBlocked,
        limitLabel: permittedCap.label,
      },
      configuredPercent: Number.isFinite(configuredPercent) ? configuredPercent : null,
      configuredAmount: Number.isFinite(configuredPercent) ? toNumber(percentToAmount(configuredPercent), 2) : null,
      permittedPercent,
      permittedAmount: toNumber(permittedAmount, 2),
      effectivePercent,
      effectiveAmount: toNumber(effectiveAmount, 2),
      limitingKey: limitingCap.key,
      limitingLabel: limitingCap.label,
      limitingRuleId: limitingCap.ruleId ?? null,
      manualOverrideBlocked,
      caps: caps.map((cap) => ({
        key: cap.key,
        label: cap.label,
        ruleId: cap.ruleId,
        amount: cap.amount,
        percent: cap.percent,
        limiting: cap.limiting,
      })),
    };
    if (manualOverrideBlocked) {
      issue(
        issues,
        "RISK_REQUEST_EXCEEDS_PERMITTED",
        "risk",
        "warning",
        riskMode === "percent"
          ? `Requested risk ${requestedPercentValue}% is not permitted for this account. The effective limit is ${permittedPercent}% (limited by ${limitingCap.label}); position sizing uses the permitted risk.`
          : `Requested risk amount ${toNumber(requestedAmount, 2)} exceeds the permitted ${toNumber(permittedAmount, 2)} (limited by ${limitingCap.label}); position sizing uses the permitted risk.`,
      );
    }
    if (effectiveAmount <= 0n) {
      issue(
        issues,
        "NO_RISK_CAPACITY",
        "risk",
        "error",
        `No remaining risk capacity is available for this trade (limited by ${limitingCap.label}).`,
      );
      return finalizeStatus(result, issues);
    }

    // Quantity increment, min/max and rule quantity caps.
    const policy = resolveQuantityPolicy({
      instrument,
      spec: source.instrumentSpec,
      rules,
      issues,
    });
    if (!policy) return finalizeStatus(result, issues);
    result.specQuality = policy.specQuality;
    result.quantityStep = policy.stepNumber;
    result.quantityDecimals = policy.stepDecimals;
    result.quantityPolicy = {
      incrementSource: policy.source,
      specQuality: policy.specQuality,
      brokerCompatible: policy.specQuality === SPEC_QUALITY.VERIFIED,
      step: policy.stepNumber,
      stepDecimals: policy.stepDecimals,
      minimum: policy.minScaled === null ? null : toNumber(policy.minScaled, policy.stepDecimals),
      maximum: policy.maxScaled === null ? null : toNumber(policy.maxScaled, policy.stepDecimals),
      maxRuleLabel: policy.maxLabel,
      maxRuleId: policy.maxRuleId,
      maximumAllowed: policy.maxSteps === null ? null : toNumber(policy.maxSteps * policy.stepScaled, policy.stepDecimals),
    };

    const accountBalanceForEngine = balance;
    const stopUnitValue = evaluatePriceMove({
      symbol: source.symbol,
      priceDistance: pre.distances.stop,
      quantity: 1,
      referencePrice: stop,
      accountCurrency: accountCurrency ?? "",
      quoteToAccountRate: quoteRate,
      contractSize: source.contractSize,
      instrumentSpec: source.instrumentSpec,
    });
    if (stopUnitValue.status !== FINANCIAL_STATUS.VALID || stopUnitValue.valueScaled === null || stopUnitValue.valueScaled <= 0n) {
      issue(
        issues,
        "CALCULATION_UNAVAILABLE",
        "general",
        "error",
        stopUnitValue.reason ?? "The per-unit stop-loss risk could not be valued in the account currency.",
      );
      return finalizeStatus(result, issues);
    }
    // Value spread and slippage at the stop-out reference price so stop-loss
    // adverse execution is never underestimated for account-base FX pairs.
    const spreadPerUnit = evaluatePriceMove({
      symbol: source.symbol,
      priceDistance: spread,
      quantity: 1,
      referencePrice: stop,
      accountCurrency: accountCurrency ?? "",
      quoteToAccountRate: quoteRate,
      contractSize: source.contractSize,
      instrumentSpec: source.instrumentSpec,
    });
    const slippagePerUnit = evaluatePriceMove({
      symbol: source.symbol,
      priceDistance: slippage,
      quantity: 1,
      referencePrice: stop,
      accountCurrency: accountCurrency ?? "",
      quoteToAccountRate: quoteRate,
      contractSize: source.contractSize,
      instrumentSpec: source.instrumentSpec,
    });
    if (
      spreadPerUnit.status !== FINANCIAL_STATUS.VALID
      || spreadPerUnit.valueScaled === null
      || slippagePerUnit.status !== FINANCIAL_STATUS.VALID
      || slippagePerUnit.valueScaled === null
    ) {
      issue(
        issues,
        "CALCULATION_UNAVAILABLE",
        "costs",
        "error",
        spreadPerUnit.reason ?? slippagePerUnit.reason ?? "Spread and slippage costs could not be valued in the account currency.",
      );
      return finalizeStatus(result, issues);
    }

    const variableFeePerUnitScaled = decimal(commissionPerUnit)
      + spreadPerUnit.valueScaled
      + slippagePerUnit.valueScaled;
    const perUnitLossScaled = stopUnitValue.valueScaled + variableFeePerUnitScaled;
    const fixedFeesScaled = decimal(commission);
    const budgetScaled = effectiveAmount;
    const budgetFloorCents = (budgetScaled / MICRO) * MICRO;
    const availableForRisk = budgetFloorCents - fixedFeesScaled;

    let rawSteps = 0n;
    if (availableForRisk > 0n && perUnitLossScaled > 0n) {
      rawSteps = (availableForRisk * SCALE) / (perUnitLossScaled * policy.stepScaled);
    }
    const rawQuantityAvailableDec = budgetScaled - fixedFeesScaled;
    const rawQuantityScaled = rawQuantityAvailableDec > 0n && perUnitLossScaled > 0n
      ? (rawQuantityAvailableDec * SCALE) / perUnitLossScaled
      : 0n;
    result.rawQuantity = toNumber(rawQuantityScaled, 8);

    let steps = rawSteps;
    if (policy.maxSteps !== null && steps > policy.maxSteps) steps = policy.maxSteps;
    const allowedQuantityScaled = steps * policy.stepScaled;

    if (steps <= 0n) {
      if (policy.maxSteps === 0n) {
        issue(
          issues,
          "POSITION_SIZE_LIMIT_ZERO",
          "quantity",
          "error",
          `${policy.maxLabel ?? "The position-size limit"} permits no non-zero quantity for this instrument.`,
        );
      } else if (rawSteps === 0n && availableForRisk <= 0n) {
        issue(
          issues,
          "NO_RISK_CAPACITY",
          "risk",
          "error",
          "The effective risk budget does not cover the fixed commission assumptions, so no position can be sized.",
        );
      } else {
        issue(
          issues,
          "NO_TRADABLE_QUANTITY",
          "quantity",
          "error",
          `The effective risk budget is too small for one ${policy.stepNumber} quantity increment.`,
        );
      }
      result.allowedQuantity = 0;
      return finalizeStatus(result, issues);
    }
    if (policy.minScaled !== null && allowedQuantityScaled < policy.minScaled) {
      issue(
        issues,
        "BELOW_MINIMUM_QUANTITY",
        "quantity",
        "error",
        `The permitted risk budget supports ${toNumber(allowedQuantityScaled, policy.stepDecimals)} units, below the instrument minimum of ${toNumber(policy.minScaled, policy.stepDecimals)}.`,
      );
      result.allowedQuantity = 0;
      return finalizeStatus(result, issues);
    }

    // Final engine evaluations with a conservative reduction loop so rounding
    // can never leave actual risk above the permitted budget.
    const evaluateAtSteps = (stepCount) => {
      const quantityScaled = stepCount * policy.stepScaled;
      const quantityNumber = toNumber(quantityScaled, policy.stepDecimals);
      const totalFeesScaled = fixedFeesScaled + multiply(variableFeePerUnitScaled, quantityScaled);
      const fees = roundRiskUp(totalFeesScaled);
      const financial = evaluateTradeFinancials({
        symbol: source.symbol,
        side,
        entryPrice: entry,
        stopLoss: stop,
        takeProfit: target,
        quantity: quantityNumber,
        contractSize: source.contractSize,
        accountCurrency: accountCurrency ?? "",
        accountBalance: accountBalanceForEngine,
        quoteToAccountRate: quoteRate,
        conversionSource,
        conversionTimestamp,
        fees,
        instrumentSpec: source.instrumentSpec,
        exitPrice: null,
      });
      return { quantityScaled, quantityNumber, fees, financial };
    };

    let currentSteps = steps;
    let evaluation = null;
    for (let attempt = 0; attempt < 10; attempt += 1) {
      evaluation = evaluateAtSteps(currentSteps);
      const financial = evaluation.financial;
      if (financial.riskAmount.status !== FINANCIAL_STATUS.VALID || financial.riskAmount.value === null) {
        issue(
          issues,
          "CALCULATION_UNAVAILABLE",
          "general",
          "error",
          financial.riskAmount.reason ?? "The actual risk could not be verified for the rounded quantity.",
        );
        return finalizeStatus(result, issues);
      }
      const actualRiskScaled = decimal(financial.riskAmount.value, "Actual risk");
      if (actualRiskScaled <= budgetScaled) break;
      const excess = actualRiskScaled - budgetScaled;
      const lossPerStep = multiply(perUnitLossScaled, policy.stepScaled);
      if (lossPerStep <= 0n) {
        issue(issues, "CALCULATION_UNAVAILABLE", "general", "error", "The per-increment risk could not be valued while correcting rounding.");
        return finalizeStatus(result, issues);
      }
      const drop = (excess + lossPerStep - 1n) / lossPerStep + 1n;
      currentSteps = drop >= currentSteps ? 0n : currentSteps - drop;
      if (currentSteps <= 0n) break;
    }
    if (!evaluation || currentSteps <= 0n) {
      issue(
        issues,
        "NO_TRADABLE_QUANTITY",
        "quantity",
        "error",
        "After rounding, no quantity within the permitted risk budget remains.",
      );
      result.allowedQuantity = 0;
      return finalizeStatus(result, issues);
    }
    const finalFinancial = evaluation.financial;
    if (
      finalFinancial.status !== FINANCIAL_STATUS.VALID
      || finalFinancial.riskAmount.status !== FINANCIAL_STATUS.VALID
      || finalFinancial.riskAmount.value === null
      || decimal(finalFinancial.riskAmount.value, "Actual risk") > budgetScaled
    ) {
      issue(
        issues,
        "CALCULATION_UNAVAILABLE",
        "general",
        "error",
        finalFinancial.riskAmount.reason ?? "Actual risk after rounding could not be confirmed within the permitted budget.",
      );
      return finalizeStatus(result, issues);
    }
    const finalQuantityScaled = evaluation.quantityScaled;
    if (policy.minScaled !== null && finalQuantityScaled < policy.minScaled) {
      issue(
        issues,
        "BELOW_MINIMUM_QUANTITY",
        "quantity",
        "error",
        "Correcting for rounding left a quantity below the instrument minimum.",
      );
      result.allowedQuantity = 0;
      return finalizeStatus(result, issues);
    }

    result.allowedQuantity = evaluation.quantityNumber;
    result.financial = finalFinancial;
    result.engineStatus = finalFinancial.status;
    result.actualRisk = finalFinancial.riskAmount.value;
    result.actualRiskPercent = finalFinancial.riskPercent.status === FINANCIAL_STATUS.VALID
      ? finalFinancial.riskPercent.value
      : null;
    result.grossReward = finalFinancial.rewardAmount.status === FINANCIAL_STATUS.VALID
      ? finalFinancial.rewardAmount.value
      : null;
    result.estimatedFees = evaluation.fees;
    result.netReward = result.grossReward !== null
      ? roundCurrency(decimal(result.grossReward, "Gross reward") - decimal(evaluation.fees, "Fees"))
      : null;
    result.grossRr = finalFinancial.rr.status === FINANCIAL_STATUS.VALID ? finalFinancial.rr.value : null;
    if (result.netReward !== null && result.actualRisk !== null && result.actualRisk > 0) {
      result.netRr = toNumber(
        divide(decimal(result.netReward, "Net reward"), decimal(result.actualRisk, "Actual risk"), "Actual risk"),
        3,
      );
    }
    result.costs = {
      fixedCommission: commission,
      commissionPerUnit,
      spread,
      slippage,
      variableFeePerUnit: toNumber(variableFeePerUnitScaled, 8),
      spreadCost: toNumber(multiply(spreadPerUnit.valueScaled, finalQuantityScaled), 8),
      slippageCost: toNumber(multiply(slippagePerUnit.valueScaled, finalQuantityScaled), 8),
      estimatedFees: evaluation.fees,
      source: "user_assumptions",
      adverseExecution: {
        appliedToStopRisk: true,
        appliedToNetReward: true,
        appliedToBreakEven: true,
        spreadEntered: spread > 0,
        slippageEntered: slippage > 0,
        limitation: spread > 0 || slippage > 0
          ? "Spread and slippage are user-entered price-distance assumptions applied to stop risk, net reward, and break-even; live bid/ask depth and gap risk are not modelled."
          : "No spread or slippage assumptions entered; actual execution risk will be higher under live bid/ask spread, slippage, or market gaps.",
      },
    };
    result.values.quantities = policy.specQuality === SPEC_QUALITY.VERIFIED ? "engine" : "estimated";
    result.values.actualRisk = "engine";
    result.values.actualRiskPercent = result.actualRiskPercent === null ? "unavailable" : "engine";
    result.values.grossReward = result.grossReward === null ? "unavailable" : "engine";
    result.values.estimatedFees = "estimated";
    result.values.netReward = result.netReward === null ? "unavailable" : "estimated";
    result.values.grossRr = result.grossRr === null ? "unavailable" : "engine";
    result.values.netRr = result.netRr === null ? "unavailable" : "estimated";

    // Margin is only shown when a trusted specification supplies a margin rate.
    const marginRateRaw = source.instrumentSpec && typeof source.instrumentSpec === "object"
      ? source.instrumentSpec.marginRatePercent
      : null;
    const marginRate = marginRateRaw === null || marginRateRaw === undefined || marginRateRaw === ""
      ? null
      : Number(marginRateRaw);
    if (marginRate !== null && Number.isFinite(marginRate) && marginRate > 0 && finalFinancial.notional.status === FINANCIAL_STATUS.VALID && finalFinancial.notional.value !== null) {
      result.margin = {
        status: "estimated",
        value: roundCurrency(divide(
          multiply(decimal(finalFinancial.notional.value, "Notional"), decimal(marginRate, "Margin rate")),
          decimal(100, "Percent"),
          "Margin",
        )),
        reason: null,
      };
      result.values.margin = "estimated";
    } else if (marginRate !== null && (!Number.isFinite(marginRate) || marginRate < 0)) {
      result.margin = {
        status: "unavailable",
        value: null,
        reason: "The supplied margin rate is invalid.",
      };
    }

    // Break-even (costs only, entry price assumed as execution price).
    if (evaluation.fees === 0) {
      result.breakEven = {
        status: "calculated",
        value: entry,
        reason: "No cost assumptions were entered; break-even equals entry.",
      };
      result.values.breakEven = "calculated";
    } else {
      const unitValue = evaluatePriceMove({
        symbol: source.symbol,
        priceDistance: 1,
        quantity: evaluation.quantityNumber,
        referencePrice: entry,
        accountCurrency: accountCurrency ?? "",
        quoteToAccountRate: quoteRate,
        contractSize: source.contractSize,
        instrumentSpec: source.instrumentSpec,
      });
      if (unitValue.status === FINANCIAL_STATUS.VALID && unitValue.valueScaled !== null && unitValue.valueScaled > 0n) {
        const feeDistanceScaled = divide(decimal(evaluation.fees, "Fees"), unitValue.valueScaled, "Break-even");
        const entryScaled = decimal(entry, "Entry price");
        const breakEvenScaled = side === "long" ? entryScaled + feeDistanceScaled : entryScaled - feeDistanceScaled;
        result.breakEven = {
          status: "estimated",
          value: toNumber(breakEvenScaled, 8),
          reason: "Estimated from entered costs and the current conversion rate; spread/slippage are applied as cost amounts.",
        };
        result.values.breakEven = "estimated";
      } else {
        result.breakEven = {
          status: "unavailable",
          value: null,
          reason: unitValue.reason ?? "Costs could not be converted into a price distance.",
        };
      }
    }

    return finalizeStatus(result, issues);
  } catch (error) {
    issue(
      issues,
      "CALCULATION_ERROR",
      "general",
      "error",
      error instanceof Error ? `The calculator could not complete the calculation: ${error.message}` : "The calculator could not complete the calculation.",
    );
    return finalizeStatus(result, issues);
  }
}

/**
 * Extract additional risk-percent caps from an authoritative rule-engine
 * verdict. This lets the UI re-size after the server reports a risk limit that
 * is only known server-side (for example recovery-mode reduced risk).
 */
export function extractGovernanceRiskCaps(evaluation) {
  const caps = [];
  if (!evaluation || !Array.isArray(evaluation.triggeredRules)) return caps;
  for (const rule of evaluation.triggeredRules) {
    if (!rule || String(rule.metric ?? "").trim().toLowerCase() !== "risk_per_trade") continue;
    const threshold = Number(rule.threshold);
    if (!Number.isFinite(threshold) || threshold < 0) continue;
    caps.push({
      ruleId: rule.ruleId ?? null,
      label: rule.ruleName ?? "Risk limit",
      percent: threshold,
    });
  }
  return caps;
}
