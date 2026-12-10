import { headers } from "next/headers";
import { log, runWithLogContext, type LogContext } from "./log";
import { REQUEST_ID_HEADER } from "./request-id";

/** This request's id, as the proxy set it. */
export async function currentRequestId() {
  return (await headers()).get(REQUEST_ID_HEADER) ?? undefined;
}

/**
 * Run a route handler with the request's log context, then log `event` with
 * the response status and how long it took. Errors are left to
 * instrumentation.ts, which reports them with the same request id.
 */
export async function withRequestLog(
  event: string,
  request: Request,
  context: LogContext,
  handle: () => Promise<Response>,
) {
  const started = performance.now();
  return runWithLogContext({ requestId: await currentRequestId(), ...context }, async () => {
    const response = await handle();
    log.info(event, {
      method: request.method,
      path: new URL(request.url).pathname,
      status: response.status,
      durationMs: Math.round(performance.now() - started),
    });
    return response;
  });
}
