import { describeError, log } from "./log";
import { REQUEST_ID_HEADER } from "./request-id";

/** What the error tracker receives: the error and the tags it can be searched by. */
export type TrackedError = { error: unknown; tags: Record<string, string> };
type ErrorTracker = (tracked: TrackedError) => void;

let tracker: ErrorTracker | null = null;
/** Errors already reported: a failure shared by a page and its metadata reaches onRequestError twice. */
const reported = new WeakSet<object>();

/** Set where errors are tracked (Sentry once a DSN is configured); null means log only. */
export function setErrorTracker(next: ErrorTracker | null) {
  tracker = next;
}

/** The shape Next.js passes to `onRequestError` in instrumentation.ts. */
type FailedRequest = { path: string; method: string; headers: Record<string, string | string[] | undefined> };
type FailedRoute = { routerKind: string; routePath: string; routeType: string };

/**
 * Report an error no handler caught: log it as `request.failed` and hand it to
 * the error tracker. The query string is dropped, as it can hold tokens.
 */
export function reportRequestError(error: unknown, request: FailedRequest, route: FailedRoute) {
  if (error && typeof error === "object") {
    if (reported.has(error)) return;
    reported.add(error);
  }
  const header = (name: string) => [request.headers[name] ?? ""].flat()[0] ?? "";
  const tags = {
    requestId: header(REQUEST_ID_HEADER),
    method: request.method,
    path: request.path.split("?")[0],
    host: header("host"),
    routePath: route.routePath,
    routeType: route.routeType,
  };
  log.error("request.failed", error, tags);
  if (!tracker) return;
  try {
    tracker({ error, tags });
  } catch (trackerError) {
    log.warn("error_tracker.failed", { error: describeError(trackerError) });
  }
}
