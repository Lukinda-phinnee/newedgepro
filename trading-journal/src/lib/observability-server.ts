import { AsyncLocalStorage } from "node:async_hooks";
import {
  REQUEST_ID_HEADER,
  buildLogRecord,
  classifyErrorCategory,
  resolveRequestId,
  serializeLogRecord,
} from "./observability.mjs";

export interface RequestContext {
  requestId: string;
  route: string;
  method: string;
  startedAt: number;
}

const requestStorage = new AsyncLocalStorage<RequestContext>();

export function getRequestContext(): RequestContext | undefined {
  return requestStorage.getStore();
}

export function logApiEvent(input: {
  level?: "info" | "warn" | "error";
  event?: string;
  route?: string;
  method?: string;
  operation: string;
  outcome: string;
  status: number;
  errorCategory?: string | null;
  error?: unknown;
  tradeId?: string | null;
  accountId?: string | null;
}): void {
  const context = requestStorage.getStore();
  const record = buildLogRecord({
    ...input,
    event: input.event ?? "api_request",
    route: input.route ?? context?.route ?? null,
    method: input.method ?? context?.method ?? null,
    requestId: context?.requestId ?? null,
    durationMs: context ? Date.now() - context.startedAt : null,
    errorCategory:
      input.errorCategory
      ?? (input.error ? classifyErrorCategory({ status: input.status, error: input.error }) : null),
  });
  const line = serializeLogRecord(record);
  if (record.level === "error") console.error(line);
  else if (record.level === "warn") console.warn(line);
  else console.info(line);
}

type RouteHandler<T extends Request> = (
  request: T,
  context: RequestContext,
  routeContext: unknown,
) => Promise<Response>;

/**
 * Wraps an API route handler with request correlation, response header
 * propagation and a last-resort structured error boundary. Incoming IDs are
 * accepted only when they are safe log-safe tokens; otherwise a fresh UUID is
 * generated. Never log request bodies, cookies or credentials here.
 */
export function withApiRequestContext<T extends Request>(route: string, handler: RouteHandler<T>) {
  return async (request: T, routeContext?: unknown): Promise<Response> => {
    const requestId = resolveRequestId(request.headers.get(REQUEST_ID_HEADER));
    const context: RequestContext = {
      requestId,
      route,
      method: request.method,
      startedAt: Date.now(),
    };

    return requestStorage.run(context, async () => {
      let response: Response;
      try {
        response = await handler(request, context, routeContext);
      } catch (error) {
        logApiEvent({
          level: "error",
          operation: "request",
          outcome: "unhandled_error",
          status: 500,
          error,
        });
        response = Response.json(
          { error: "Internal server error" },
          { status: 500 },
        );
      }
      response.headers.set(REQUEST_ID_HEADER, requestId);
      return response;
    });
  };
}
