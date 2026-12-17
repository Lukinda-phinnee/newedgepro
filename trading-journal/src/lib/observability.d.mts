export const REQUEST_ID_HEADER: string;

export interface LogErrorInfo {
  name: string | null;
  code: string | null;
  message: string | null;
}

export interface LogRecordInput {
  timestamp?: string;
  level?: "info" | "warn" | "error";
  event?: string;
  requestId?: string | null;
  route?: string | null;
  method?: string | null;
  operation?: string | null;
  outcome?: string | null;
  status?: number | null;
  errorCategory?: string | null;
  tradeId?: string | null;
  accountId?: string | null;
  durationMs?: number | null;
  error?: unknown;
}

export interface LogRecord {
  timestamp: string;
  level: "info" | "warn" | "error";
  event: string;
  requestId: string | null;
  route: string | null;
  method: string | null;
  operation: string | null;
  outcome: string | null;
  status: number | null;
  errorCategory: string | null;
  tradeId: string | null;
  accountId: string | null;
  durationMs: number | null;
  errorName: string | null;
  errorCode: string | null;
  errorMessage: string | null;
}

export function normalizeRequestId(value: unknown): string | null;
export function defaultRequestId(): string;
export function resolveRequestId(headerValue: unknown, generator?: () => string): string;
export function sanitizeErrorForLog(error: unknown): LogErrorInfo;
export function classifyErrorCategory(input?: { status?: number | null; error?: unknown; source?: string }): string;
export function buildLogRecord(input?: LogRecordInput): LogRecord;
export function serializeLogRecord(record: LogRecord): string;
