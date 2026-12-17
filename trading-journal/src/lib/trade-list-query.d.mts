export const TRADE_LIST_DEFAULT_PAGE_SIZE: number;
export const TRADE_LIST_MAX_PAGE_SIZE: number;
export const TRADE_LIST_DEFAULT_SORT: string;
export const TRADE_LIST_MAX_PAGE: number;
export const TRADE_LIST_SORTS: readonly string[];
export const TRADE_LIST_SIDES: readonly string[];
export const TRADE_LIST_OUTCOMES: readonly string[];
export const TRADE_LIST_REVIEW_STATUSES: readonly string[];
export const TRADE_LIST_FOLLOWED_RULES: readonly string[];
export const TRADE_LIST_DISCIPLINE: readonly string[];
export const TRADE_LIST_MEDIA: readonly string[];

export interface TradeListQuery {
  accountId: string | null;
  page: number;
  pageSize: number;
  offset: number;
  search: string | null;
  side: string | null;
  outcome: string | null;
  strategy: string | null;
  reviewStatus: string | null;
  executionGrade: string | null;
  followedRules: string | null;
  discipline: string | null;
  media: string | null;
  from: string | null;
  to: string | null;
  sort: string;
}

export type TradeListQueryResult =
  | { ok: true; params: TradeListQuery }
  | { ok: false; error: { code: "INVALID_TRADE_QUERY"; field: string; message: string } };

export interface TradeListPagination {
  page: number;
  pageSize: number;
  total: number;
  totalPages: number;
  hasNextPage: boolean;
  hasPreviousPage: boolean;
}

export interface TradeListSql {
  rows: { text: string; values: unknown[] };
  summary: { text: string; values: unknown[] };
}

export function parseTradeListQuery(searchParams: URLSearchParams | Record<string, string | undefined>): TradeListQueryResult;
export function buildTradeListPagination(input: { page: number; pageSize: number; total: number }): TradeListPagination;
export function buildTradeListSql(userId: string, params: TradeListQuery): TradeListSql;
