export type FinancialStatus =
  | "VALID"
  | "MISSING_DATA"
  | "INVALID_INPUT"
  | "UNSUPPORTED_INSTRUMENT"
  | "MISSING_CONVERSION_RATE";

export interface FinancialValue<T = number> {
  status: FinancialStatus;
  value: T | null;
  reason: string | null;
}

export interface RatioValue extends FinancialValue<number> {
  formatted?: string | null;
}

export interface TradeInstrument {
  symbol: string;
  assetClass: "forex" | "futures" | "metal" | "crypto" | "stock" | "contract";
  baseCurrency: string | null;
  quoteCurrency: string;
  /** Quote-currency value of a one-point move for one quantity unit. */
  multiplier: number;
  tickSize: number;
  priceDecimals: number;
  /** Maximum quantity decimal places; null means unconstrained. */
  quantityDecimals: number | null;
  distanceUnit: "pips" | "pts";
}

export interface LegValidation {
  ok: boolean;
  reason: string | null;
}

export interface TradeDistances {
  unit: "pips" | "pts" | null;
  pipSize: number | null;
  stop: number | null;
  target: number | null;
  stopUnits: number | null;
  targetUnits: number | null;
}

export interface TradeFinancialSnapshot {
  engine: string;
  symbol: string;
  assetClass: string | null;
  side: string | null;
  entryPrice: number | null;
  stopLoss: number | null;
  takeProfit: number | null;
  exitPrice: number | null;
  quantity: number | null;
  multiplier: number | null;
  quantityDecimals: number | null;
  quoteCurrency: string | null;
  accountCurrency: string | null;
  accountBalance: number | null;
  quoteToAccountRate: number | null;
  conversionSource: string | null;
  conversionTimestamp: string | null;
  referenceRates: {
    notional: number | null;
    risk: number | null;
    reward: number | null;
    pnl: number | null;
  } | null;
  fees: number;
}

export interface TradeFinancials {
  version: string;
  status: FinancialStatus;
  reason: string | null;
  reasons: string[];
  instrument: TradeInstrument | null;
  validation: {
    entry: LegValidation;
    quantity: LegValidation;
    stopLoss: LegValidation;
    takeProfit: LegValidation;
  };
  distances: TradeDistances;
  riskAmount: FinancialValue;
  rewardAmount: FinancialValue;
  riskPercent: FinancialValue;
  rr: RatioValue;
  pnl: FinancialValue;
  rMultiple: FinancialValue;
  notional: FinancialValue;
  returnOnAccountPercent: FinancialValue;
  notionalExposurePercent: FinancialValue;
  conversion: { rate: number | null; source: string | null; timestamp: string | null };
  riskVerifiable: boolean;
  snapshot: TradeFinancialSnapshot | { input: unknown; version: string } | null;
}

export interface TradeFinancialInput {
  symbol: string;
  side: "long" | "short";
  entryPrice: number;
  stopLoss?: number | null;
  takeProfit?: number | null;
  exitPrice?: number | null;
  /** Lots for Forex, contracts/units for every other asset class. */
  quantity: number;
  contractSize?: number;
  accountCurrency: string;
  accountBalance?: number | null;
  quoteToAccountRate?: number | null;
  /** Provenance supplied by the server route when the rate came from an FX provider. */
  conversionSource?: string | null;
  conversionTimestamp?: string | null;
  fees?: number;
  instrumentSpec?: {
    assetClass?: TradeInstrument["assetClass"];
    quoteCurrency: string;
    multiplier: number;
    tickSize: number;
    priceDecimals?: number;
    quantityDecimals?: number | null;
  };
}

export const FINANCIAL_STATUS: Readonly<{
  VALID: "VALID";
  MISSING_DATA: "MISSING_DATA";
  INVALID_INPUT: "INVALID_INPUT";
  UNSUPPORTED_INSTRUMENT: "UNSUPPORTED_INSTRUMENT";
  MISSING_CONVERSION_RATE: "MISSING_CONVERSION_RATE";
}>;

export const TRADE_FINANCIAL_VERSION: string;

export function resolveInstrument(
  symbol: string,
  overrides?: {
    contractSize?: number;
    assetClass?: TradeInstrument["assetClass"];
    quoteCurrency?: string;
    multiplier?: number;
    tickSize?: number;
    priceDecimals?: number;
    quantityDecimals?: number | null;
  },
): TradeInstrument;

export function evaluateTradeFinancials(input: TradeFinancialInput): TradeFinancials;

export function calculateRealizedR(input: {
  pnl: number | null | undefined;
  initialRisk: number | null | undefined;
  initialRiskStatus?: string | null;
}): FinancialValue;

export interface PriceMoveValue extends FinancialValue {
  /** Fixed-point (10^12) amount, for rounding-safe composition. */
  valueScaled: bigint | null;
  /** Conversion rate applied to the quote-currency amount. */
  rate: number | null;
  /** Provenance of the conversion rate (identity, pair_price_inverse, provided). */
  source: string | null;
}

export function evaluatePriceMove(input: {
  symbol: string;
  priceDistance: number;
  quantity?: number;
  referencePrice?: number | null;
  accountCurrency: string;
  quoteToAccountRate?: number | null;
  contractSize?: number;
  instrumentSpec?: TradeFinancialInput["instrumentSpec"];
}): PriceMoveValue;

export function describeFinancialStatus(result: TradeFinancials | null | undefined): string;
