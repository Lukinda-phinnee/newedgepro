export const REQUEST_ID_HEADER = "x-request-id";

const REQUEST_ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{7,127}$/;
const SENSITIVE_FIELD_PATTERN = /\b(password|passcode|token|secret|api[_-]?key|cookie|authorization|session)\b/gi;
const SECRET_TOKEN_PATTERN = /\b(?:sk|gsk|pk)_[A-Za-z0-9_-]{8,}\b/g;
const BEARER_PATTERN = /Bearer\s+[A-Za-z0-9._~+/=-]+/gi;
const KEY_VALUE_PATTERN = /\b(password|passcode|token|secret|api[_-]?key|cookie|authorization)\s*[:=]\s*("[^"]*"|'[^']*'|[^\s,;]+)/gi;

export function normalizeRequestId(value) {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  if (!REQUEST_ID_PATTERN.test(trimmed)) return null;
  return trimmed;
}

export function defaultRequestId() {
  return globalThis.crypto.randomUUID();
}

export function resolveRequestId(headerValue, generator = defaultRequestId) {
  const incoming = normalizeRequestId(headerValue);
  if (incoming) return incoming;
  const generated = generator();
  return normalizeRequestId(generated) ?? globalThis.crypto.randomUUID();
}

function cleanMessage(value, maxLength = 500) {
  if (typeof value !== "string") return null;
  return value
    .replace(/\r|\n/g, " ")
    .replace(BEARER_PATTERN, "Bearer [redacted]")
    .replace(KEY_VALUE_PATTERN, "$1=[redacted]")
    .replace(SECRET_TOKEN_PATTERN, "[redacted]")
    .replace(SENSITIVE_FIELD_PATTERN, "[redacted-field]")
    .slice(0, maxLength)
    .trim();
}

export function sanitizeErrorForLog(error) {
  if (error === null || error === undefined) {
    return { name: null, code: null, message: null };
  }
  if (error instanceof Error) {
    const code = typeof error.code === "string" ? error.code.slice(0, 80) : null;
    return {
      name: cleanMessage(error.name, 100),
      code,
      message: cleanMessage(error.message),
    };
  }
  return {
    name: typeof error === "object" ? cleanMessage(error.constructor?.name ?? "Object", 100) : "Value",
    code: typeof error === "object" && typeof error.code === "string" ? error.code.slice(0, 80) : null,
    message: cleanMessage(typeof error === "string" ? error : "Non-error value"),
  };
}

export function classifyErrorCategory({ status, error, source } = {}) {
  if (source === "provider") return "PROVIDER_ERROR";
  if (error?.name === "AbortError" || error?.name === "TimeoutError") {
    return status === 504 ? "TIMEOUT" : "CLIENT_ABORT";
  }
  if (status === 400 || status === 422) return "VALIDATION_ERROR";
  if (status === 401 || status === 403) return "AUTH_ERROR";
  if (status === 404) return "NOT_FOUND";
  if (status === 408) return "TIMEOUT";
  if (status === 409) return "CONFLICT";
  if (status === 429) return "RATE_LIMITED";
  if (status && status >= 500) return "INTERNAL_ERROR";
  const code = typeof error?.code === "string" ? error.code : "";
  if (error?.name === "NeonDbError" || /^(08|22|23|40|42|57)/.test(code)) return "DATABASE_ERROR";
  if (error?.name === "TypeError" || error?.name === "FetchError") return "DEPENDENCY_ERROR";
  return "UNKNOWN_ERROR";
}

export function buildLogRecord(input = {}) {
  const errorInfo = sanitizeErrorForLog(input.error);
  return {
    timestamp: typeof input.timestamp === "string" ? input.timestamp : new Date().toISOString(),
    level: input.level === "info" || input.level === "warn" ? input.level : "error",
    event: typeof input.event === "string" ? input.event : "api_request",
    requestId: normalizeRequestId(input.requestId) ?? null,
    route: typeof input.route === "string" ? input.route.slice(0, 200) : null,
    method: typeof input.method === "string" ? input.method.slice(0, 10) : null,
    operation: typeof input.operation === "string" ? input.operation.slice(0, 80) : null,
    outcome: typeof input.outcome === "string" ? input.outcome.slice(0, 80) : null,
    status: Number.isInteger(input.status) ? input.status : null,
    errorCategory: typeof input.errorCategory === "string" ? input.errorCategory.slice(0, 80) : null,
    tradeId: typeof input.tradeId === "string" ? input.tradeId.slice(0, 100) : null,
    accountId: typeof input.accountId === "string" ? input.accountId.slice(0, 100) : null,
    durationMs: Number.isFinite(input.durationMs) ? Math.max(0, Math.round(input.durationMs)) : null,
    errorName: errorInfo.name,
    errorCode: errorInfo.code,
    errorMessage: errorInfo.message,
  };
}

export function serializeLogRecord(record) {
  return JSON.stringify(record);
}
