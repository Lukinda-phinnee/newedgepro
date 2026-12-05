export type ForexFinancialInput = {
  symbol: string;
  side: "long" | "short";
  entryPrice: number | string;
  stopLoss?: number | string | null;
  exitPrice?: number | string;
  quantityLots: number | string;
  contractSize?: number | string;
  accountCurrency: string;
  quoteToAccountRate?: number | string | null;
  fees?: number | string;
};

export function getForexPair(symbol: string): { symbol: string; baseCurrency: string; quoteCurrency: string } | null;
export function calculateForexRisk(input: ForexFinancialInput & { stopLoss: number | string | null }): number;
export function calculateForexPnl(input: ForexFinancialInput & { exitPrice: number | string }): number;
export function calculateForexNotional(input: Omit<ForexFinancialInput, "side" | "stopLoss" | "exitPrice" | "fees">): number;
export function calculateForexPipInfo(input: { symbol: string; entryPrice: number | string; exitPrice?: number | string | null; side: "long" | "short"; stopLoss?: number | string | null; takeProfit?: number | string | null }): { unit: "pips"; pipSize: number; diff: number | null; pipsFormatted: string | null; slPips: number | null; tpPips: number | null; riskRewardRatio: string | null; rMultiple: number | null } | null;
export function calculateRiskPercent(riskAmount: number | string, balance: number | string): number;
