import type { Trade } from "@/types/trade";
import type { TradeListPagination } from "@/lib/trade-list-query.mjs";

export interface TradeListResponse {
  trades: Trade[];
  pagination: TradeListPagination;
  summary: {
    count: number;
    totalPnl: number;
    wins: number;
    losses: number;
    winRate: number;
  };
}

export type TradeListQueryParams = Record<string, string | number | undefined>;

function buildQueryString(params: TradeListQueryParams): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value === undefined || value === "") continue;
    search.set(key, String(value));
  }
  const serialized = search.toString();
  return serialized ? `?${serialized}` : "";
}

export async function fetchTradeListPage(
  params: TradeListQueryParams,
  options: { signal?: AbortSignal } = {},
): Promise<TradeListResponse> {
  const response = await fetch(`/api/trades${buildQueryString(params)}`, {
    signal: options.signal,
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Trade list request failed (${response.status})`);
  }
  const data = (await response.json()) as Partial<TradeListResponse>;
  return {
    trades: Array.isArray(data.trades) ? data.trades : [],
    pagination: data.pagination ?? {
      page: 1,
      pageSize: 25,
      total: 0,
      totalPages: 0,
      hasNextPage: false,
      hasPreviousPage: false,
    },
    summary: data.summary ?? {
      count: 0,
      totalPnl: 0,
      wins: 0,
      losses: 0,
      winRate: 0,
    },
  };
}

/**
 * Walks bounded server pages for analytics views that intentionally need the
 * complete matching history (never an unbounded single request). The API caps
 * pageSize at 200, and the safety limit prevents runaway loops.
 */
export async function fetchAllTradePages(
  params: TradeListQueryParams,
  options: { signal?: AbortSignal } = {},
): Promise<Trade[]> {
  const pageSize = 200;
  const trades: Trade[] = [];
  for (let page = 1; page <= 10_000; page += 1) {
    const result = await fetchTradeListPage(
      { ...params, page, pageSize },
      options,
    );
    trades.push(...result.trades);
    if (!result.pagination.hasNextPage) break;
  }
  return trades;
}
