import { AsyncLocalStorage } from "node:async_hooks";

/**
 * Structured logging. Every line is one JSON event with a stable name from
 * docs/logging.md, tagged with the context of the request it happens in
 * (request id, Workspace, Artist, Site, Staff), so machines can follow a
 * request from start to error. Personal data never reaches the log: fields
 * named like secrets or emails are redacted, and email addresses are scrubbed
 * from every string.
 */

export type LogContext = {
  requestId?: string;
  workspaceSlug?: string;
  workspaceId?: string;
  artistId?: string;
  siteId?: string;
  staffId?: string;
  /** Platform staff (ADR 0012) acting in the Platform admin. */
  platformStaffId?: string;
};
type Level = "debug" | "info" | "warn" | "error";
type Fields = Record<string, unknown>;

const contextStore = new AsyncLocalStorage<LogContext>();
const SECRET_KEY = /token|password|secret|cookie|authorization|email|link/i;
const EMAIL = /[^\s@"'<>()]+@[^\s@"'<>()]+\.[^\s@"'<>()]+/g;
const LEVEL_ORDER: Record<Level, number> = { debug: 10, info: 20, warn: 30, error: 40 };

let sink: ((line: string) => void) | null = null;

/** Send log lines somewhere else (tests); null restores standard output. */
export function setLogSink(next: ((line: string) => void) | null) {
  sink = next;
}

/**
 * The latest context seen for each recent request id. Next.js reports
 * unhandled errors outside the request's async context, so the error report
 * looks the Workspace, Artist and Site up here by request id.
 */
const recentRequests = new Map<string, LogContext>();
const RECENT_REQUESTS_KEPT = 1000;

function remember(context: LogContext) {
  if (!context.requestId) return;
  recentRequests.delete(context.requestId);
  recentRequests.set(context.requestId, { ...recentRequests.get(context.requestId), ...context });
  if (recentRequests.size > RECENT_REQUESTS_KEPT) {
    recentRequests.delete(recentRequests.keys().next().value!);
  }
}

/**
 * Tag a request without running inside its context, for code that renders
 * rather than handles (admin pages): an error report for it then carries these tags.
 */
export function tagRequest(context: LogContext) {
  remember(context);
}

/** What the request with this id had been tagged with, as far as is still remembered. */
export function contextOfRequest(requestId: string): LogContext {
  return { ...recentRequests.get(requestId) };
}

/** Run `fn` with this context attached to every event it logs, however deep. */
export function runWithLogContext<T>(context: LogContext, fn: () => T): T {
  const merged = { ...contextStore.getStore(), ...context };
  remember(merged);
  return contextStore.run(merged, fn);
}

/** Add to the current request's context, e.g. once the Site is known. */
export function addLogContext(context: LogContext) {
  const store = contextStore.getStore();
  if (!store) return;
  Object.assign(store, context);
  remember(store);
}

export function currentLogContext(): LogContext {
  return { ...contextStore.getStore() };
}

function minimumLevel(): Level {
  const configured = process.env.LOG_LEVEL as Level | undefined;
  if (configured && configured in LEVEL_ORDER) return configured;
  return process.env.NODE_ENV === "test" ? "warn" : "info";
}

function write(level: Level, event: string, fields: Fields = {}) {
  if (!sink && LEVEL_ORDER[level] < LEVEL_ORDER[minimumLevel()]) return;
  const line = JSON.stringify({
    ...currentLogContext(),
    ...(scrub(fields) as Fields),
    time: new Date().toISOString(),
    level,
    event,
  });
  if (sink) sink(line);
  else if (level === "error" || level === "warn") process.stderr.write(line + "\n");
  else process.stdout.write(line + "\n");
}

export const log = {
  debug: (event: string, fields?: Fields) => write("debug", event, fields),
  info: (event: string, fields?: Fields) => write("info", event, fields),
  warn: (event: string, fields?: Fields) => write("warn", event, fields),
  error: (event: string, error: unknown, fields?: Fields) =>
    write("error", event, { ...fields, error: describeError(error) }),
};

/** An error as plain data: name, message, stack, and its cause if any. */
export function describeError(error: unknown): Fields {
  if (!(error instanceof Error)) return { message: String(error) };
  const described: Fields = {
    name: error.name,
    message: withoutQueryParams(error.message),
    stack: error.stack && withoutQueryParams(error.stack),
  };
  const digest = (error as { digest?: unknown }).digest;
  if (digest) described.digest = digest;
  if (error.cause !== undefined) described.cause = describeError(error.cause);
  return described;
}

/**
 * Database errors quote the query's parameter values, which may be personal
 * data: keep the SQL, drop the values (up to the stack trace, as values can
 * span lines), and scrub email addresses.
 */
function withoutQueryParams(text: string) {
  return text.replace(/\nparams: [\s\S]*?(?=\n\s+at |$)/g, "\nparams: [redacted]").replace(EMAIL, "[email]");
}

/** A copy of an error safe to send to a third party: same name, cleaned message and stack. */
export function sanitizeError(error: unknown): Error {
  if (!(error instanceof Error)) return new Error(withoutQueryParams(String(error)));
  const copy = new Error(withoutQueryParams(error.message));
  copy.name = error.name;
  copy.stack = error.stack && withoutQueryParams(error.stack);
  return copy;
}

function scrub(value: unknown, key = ""): unknown {
  if (key && SECRET_KEY.test(key)) return "[redacted]";
  if (typeof value === "string") return value.replace(EMAIL, "[email]");
  if (Array.isArray(value)) return value.map((v) => scrub(v));
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, scrub(v, k)]));
  }
  return value;
}

/**
 * A request path fit to log: no query string, and no secret path segments.
 * A Site's private preview links carry their token in the path
 * (`/_preview/<token>` and design previews' `/_design/<token>`, see
 * src/sites/resolve-path.ts), so it is replaced.
 */
export function loggablePath(path: string) {
  return path.split("?")[0].replace(/(^|\/)(_preview|_design)\/[^/]*/, "$1$2/[redacted]");
}
