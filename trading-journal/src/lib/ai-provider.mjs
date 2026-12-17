export const AI_REQUEST_TIMEOUT_MS = 15_000;
export const AI_MAX_RETRIES = 1;
export const AI_MAX_TIMEOUT_MS = 30_000;
export const AI_MAX_RETRY_ATTEMPTS = 2;

export function sanitizeAiErrorForClient(error) {
  const code = typeof error?.code === "string" ? error.code : "AI_PROVIDER_UNAVAILABLE";
  const messages = {
    TIMEOUT: "The AI service did not respond in time. Please try again.",
    ABORTED: "The AI request was cancelled.",
    AUTH_ERROR: "The AI service configuration is not authorized. Please check the server AI configuration.",
    RATE_LIMITED: "The AI service is rate limited. Please try again shortly.",
    INVALID_RESPONSE: "The AI service returned an invalid response. Please try again.",
    NETWORK_ERROR: "The AI service could not be reached. Please check connectivity and try again.",
    PROVIDER_ERROR: "The AI service is temporarily unavailable. Please try again.",
    REQUEST_ERROR: "The AI request was rejected by the provider.",
  };
  return {
    status: error?.status === "TIMEOUT" ? "TIMEOUT" : code,
    message: messages[code] ?? "The AI service is temporarily unavailable. Please try again.",
  };
}

function classifyStatus(status) {
  if (status === 401 || status === 403) {
    return { code: "AUTH_ERROR", category: "AUTH_ERROR", retryable: false, status };
  }
  if (status === 429) {
    return { code: "RATE_LIMITED", category: "RATE_LIMITED", retryable: true, status };
  }
  if (status >= 500) {
    return { code: "PROVIDER_ERROR", category: "DEPENDENCY_ERROR", retryable: true, status };
  }
  if (status >= 400) {
    return { code: "REQUEST_ERROR", category: "VALIDATION_ERROR", retryable: false, status };
  }
  return { code: "PROVIDER_ERROR", category: "DEPENDENCY_ERROR", retryable: false, status };
}

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

/**
 * Bounded, abort-aware JSON call to an external AI HTTP provider.
 *
 * - Enforces a per-attempt timeout (capped at AI_MAX_TIMEOUT_MS).
 * - Retries only transient failures (429/5xx/network) up to a small cap.
 * - Never retries auth/validation/provider-abort failures.
 * - Links the caller's AbortSignal so client disconnect cancels the request.
 */
export async function callAiJson({
  url,
  fetchImpl = globalThis.fetch,
  timeoutMs = AI_REQUEST_TIMEOUT_MS,
  maxRetries = AI_MAX_RETRIES,
  signal,
  init = {},
  sleep = delay,
}) {
  const effectiveTimeout = Math.min(
    Math.max(1, Number.isFinite(timeoutMs) ? Number(timeoutMs) : AI_REQUEST_TIMEOUT_MS),
    AI_MAX_TIMEOUT_MS,
  );
  const retries = Math.min(
    Math.max(0, Number.isInteger(maxRetries) ? maxRetries : AI_MAX_RETRIES),
    Math.max(0, AI_MAX_RETRY_ATTEMPTS - 1),
  );
  let attempts = 0;

  for (let attempt = 0; attempt <= retries; attempt += 1) {
    if (signal?.aborted) {
      return {
        ok: false,
        status: 0,
        attempts,
        error: { code: "ABORTED", category: "CLIENT_ABORT", retryable: false, status: 499 },
      };
    }
    attempts = attempt + 1;
    const controller = new AbortController();
    let timedOut = false;
    const onParentAbort = () => controller.abort();
    if (signal) signal.addEventListener("abort", onParentAbort, { once: true });
    const timer = setTimeout(() => {
      timedOut = true;
      controller.abort();
    }, effectiveTimeout);
    if (typeof timer.unref === "function") timer.unref();

    try {
      const response = await fetchImpl(url, { ...init, signal: controller.signal });
      if (!response.ok) {
        const classified = classifyStatus(response.status);
        if (classified.retryable && attempt < retries) {
          await sleep(250 * (attempt + 1));
          continue;
        }
        return { ok: false, status: response.status, attempts, error: classified };
      }
      try {
        const data = await response.json();
        return { ok: true, status: response.status, attempts, data };
      } catch {
        return {
          ok: false,
          status: response.status,
          attempts,
          error: { code: "INVALID_RESPONSE", category: "DEPENDENCY_ERROR", retryable: false, status: response.status },
        };
      }
    } catch {
      if (signal?.aborted) {
        return {
          ok: false,
          status: 0,
          attempts,
          error: { code: "ABORTED", category: "CLIENT_ABORT", retryable: false, status: 499 },
        };
      }
      if (timedOut) {
        return {
          ok: false,
          status: 0,
          attempts,
          error: { code: "TIMEOUT", category: "TIMEOUT", retryable: false, status: 504 },
        };
      }
      if (attempt < retries) {
        await sleep(250 * (attempt + 1));
        continue;
      }
      return {
        ok: false,
        status: 0,
        attempts,
        error: { code: "NETWORK_ERROR", category: "DEPENDENCY_ERROR", retryable: true, status: 503 },
      };
    } finally {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onParentAbort);
    }
  }

  return {
    ok: false,
    status: 0,
    attempts,
    error: { code: "PROVIDER_ERROR", category: "DEPENDENCY_ERROR", retryable: false, status: 503 },
  };
}
