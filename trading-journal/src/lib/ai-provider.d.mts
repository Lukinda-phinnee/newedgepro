export const AI_REQUEST_TIMEOUT_MS: number;
export const AI_MAX_RETRIES: number;
export const AI_MAX_TIMEOUT_MS: number;
export const AI_MAX_RETRY_ATTEMPTS: number;

export interface AiFailureError {
  code: string;
  category: string;
  retryable: boolean;
  status: number;
}

export type AiCallResult<T = unknown> =
  | { ok: true; status: number; attempts: number; data: T }
  | { ok: false; status: number; attempts: number; error: AiFailureError };

export function sanitizeAiErrorForClient(error: AiFailureError | unknown): {
  status: string;
  message: string;
};

export function callAiJson<T = unknown>(input: {
  url: string;
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
  maxRetries?: number;
  signal?: AbortSignal;
  init?: RequestInit;
  sleep?: (ms: number) => Promise<void>;
}): Promise<AiCallResult<T>>;
