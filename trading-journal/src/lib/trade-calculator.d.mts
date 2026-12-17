import type { TradeFinancials, TradeInstrument } from "./trade-financials.mjs";

export type CalculatorSpecQuality = "VERIFIED" | "ESTIMATED" | "UNKNOWN" | "UNSUPPORTED";
export const SPEC_QUALITY: Readonly<Record<CalculatorSpecQuality, CalculatorSpecQuality>>;

export type CalculatorCategory = "forex" | "stocks" | "futures" | "crypto";
export type CalculatorStatus = "OK" | "INVALID_INPUT" | "UNVERIFIED" | "UNSUPPORTED_INSTRUMENT";
export type CalculatorValueQuality =
  | "engine"
  | "estimated"
  | "calculated"
  | "unavailable";

export interface CalculatorIssue {
  code: string;
  field: string;
  severity: "error" | "warning" | "info";
  message: string;
}

export interface CalculatorAccountMetrics {
  dailyLossRemaining?: number;
  drawdownRemaining?: number;
  [key: string]: unknown;
}

export interface CalculatorAccount {
  id?: string;
  name?: string;
  currency: string;
  currentBalance: number;
  startingBalance?: number;
  riskPerTradePercent: number;
  status?: string;
  metrics?: CalculatorAccountMetrics | null;
  [key: string]: unknown;
}

export interface CalculatorRule {
  id?: string;
  ruleName?: string;
  condition?: string;
  comparisonOperator?: string;
  thresholdValue?: unknown;
  isActive?: boolean;
  consequence?: string;
  [key: string]: unknown;
}

export interface CalculatorInstrumentSpec {
  assetClass?: TradeInstrument["assetClass"];
  quoteCurrency?: string;
  multiplier?: number;
  tickSize?: number;
  priceDecimals?: number;
  quantityDecimals?: number | null;
  quantityIncrement?: number | string | null;
  quantityMin?: number | string | null;
  quantityMax?: number | string | null;
  marginRatePercent?: number | null;
  [key: string]: unknown;
}

export interface CalculatorConversionInput {
  status?: string;
  rate?: number | null;
  source?: string | null;
  timestamp?: string | null;
  reason?: string | null;
}

export interface CalculatorOpenExposure {
  totalRiskAmount: number;
  unverifiedCount?: number;
  tradesCount?: number;
  source?: string;
}

export interface CalculatorRiskCap {
  key: string;
  label: string;
  ruleId: string | null;
  amount: number;
  percent: number;
  limiting: boolean;
}

export interface CalculatorRiskBudget {
  requested: {
    mode: "percent" | "amount";
    percent: number | null;
    amount: number;
    permitted: boolean;
    limitLabel: string;
  };
  configuredPercent: number | null;
  configuredAmount: number | null;
  permittedPercent: number;
  permittedAmount: number;
  effectivePercent: number;
  effectiveAmount: number;
  limitingKey: string;
  limitingLabel: string;
  limitingRuleId: string | null;
  manualOverrideBlocked: boolean;
  caps: CalculatorRiskCap[];
}

export interface CalculatorInput {
  symbol?: string;
  side?: "long" | "short";
  entryPrice?: number | string | null;
  stopLoss?: number | string | null;
  stopLossPrice?: number | string | null;
  takeProfit?: number | string | null;
  takeProfitPrice?: number | string | null;
  account?: CalculatorAccount;
  rules?: CalculatorRule[] | null;
  openExposure?: CalculatorOpenExposure | null;
  riskMode?: "percent" | "amount";
  riskPercent?: number | string | null;
  riskAmount?: number | string | null;
  commission?: number | string | null;
  commissionPerUnit?: number | string | null;
  spread?: number | string | null;
  slippage?: number | string | null;
  conversion?: CalculatorConversionInput | null;
  now?: Date;
  contractSize?: number;
  instrumentSpec?: CalculatorInstrumentSpec;
  governanceRiskCaps?: Array<{
    ruleId?: string | null;
    label?: string;
    percent?: number | null;
    amount?: number | null;
  }>;
}

export interface CalculatorTradeResult {
  status: CalculatorStatus;
  issues: CalculatorIssue[];
  side: "long" | "short" | null;
  category: CalculatorCategory | null;
  instrument: TradeInstrument | null;
  specQuality: CalculatorSpecQuality;
  distances: {
    unit: "pips" | "pts" | null;
    pipSize: number | null;
    stop: number | null;
    target: number | null;
    stopUnits: number | null;
    targetUnits: number | null;
  } | null;
  forex: {
    stopPips: number | null;
    targetPips: number | null;
    pipSize: number;
    pipValue: number | null;
    pipValueReason: string | null;
  } | null;
  stocks: {
    stopPoints: number | null;
    targetPoints: number | null;
    stopPercent: number | null;
    targetPercent: number | null;
  } | null;
  futures: {
    tickSize: number;
    stopTicks: number | null;
    targetTicks: number | null;
    stopPoints: number | null;
    targetPoints: number | null;
    tickValue: number | null;
    tickValueReason: string | null;
  } | null;
  crypto: {
    stopPriceMove: number | null;
    targetPriceMove: number | null;
    stopPercent: number | null;
    targetPercent: number | null;
  } | null;
  rawQuantity: number | null;
  allowedQuantity: number | null;
  quantityStep: number | null;
  quantityDecimals: number | null;
  quantityPolicy: {
    incrementSource: string;
    specQuality: CalculatorSpecQuality;
    brokerCompatible: boolean;
    step: number;
    stepDecimals: number;
    minimum: number | null;
    maximum: number | null;
    maxRuleLabel: string | null;
    maxRuleId: string | null;
    maximumAllowed: number | null;
  } | null;
  riskBudget: CalculatorRiskBudget | null;
  actualRisk: number | null;
  actualRiskPercent: number | null;
  grossReward: number | null;
  estimatedFees: number | null;
  netReward: number | null;
  grossRr: number | null;
  netRr: number | null;
  margin: { status: string; value: number | null; reason: string | null };
  breakEven: { status: string; value: number | null; reason: string | null };
  costs: {
    fixedCommission: number;
    commissionPerUnit: number;
    spread: number;
    slippage: number;
    variableFeePerUnit: number;
    spreadCost: number;
    slippageCost: number;
    estimatedFees: number;
    source: string;
    adverseExecution: {
      appliedToStopRisk: boolean;
      appliedToNetReward: boolean;
      appliedToBreakEven: boolean;
      spreadEntered: boolean;
      slippageEntered: boolean;
      limitation: string;
    };
  } | null;
  exposureTransparency: {
    source: string;
    tradesCount: number | null;
    unverifiedCount: number;
    totalRiskAmount: number;
    includes: string[];
    excludes: string[];
  } | null;
  financial: TradeFinancials | null;
  engineStatus: string | null;
  conversion: {
    required: boolean;
    status: string;
    rate: number | null;
    source: string | null;
    timestamp: string | null;
    reason: string | null;
  };
  values: Record<string, CalculatorValueQuality | string>;
}

export const CATEGORY_BY_ASSET_CLASS: Readonly<Record<string, CalculatorCategory>>;

export function getCalculatorInstrument(input?: {
  symbol?: string;
  instrumentSpec?: CalculatorInstrumentSpec;
  contractSize?: number;
}): {
  status: "OK" | "MISSING_SYMBOL" | "UNSUPPORTED";
  category: CalculatorCategory | null;
  instrument: TradeInstrument | null;
  reason: string | null;
};

export function getConversionRequirement(input?: {
  symbol?: string;
  accountCurrency?: string;
  instrumentSpec?: CalculatorInstrumentSpec;
  contractSize?: number;
}): {
  required: boolean;
  from: string | null;
  to: string | null;
  instrument: TradeInstrument | null;
  category: CalculatorCategory | null;
  reason: string | null;
};

export function calculateTrade(input?: CalculatorInput): CalculatorTradeResult;

export function extractGovernanceRiskCaps(evaluation: unknown): Array<{
  ruleId: string | null;
  label: string;
  percent: number;
}>;
