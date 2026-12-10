import type { Instrumentation } from "next";

/**
 * Runs once when the server starts. With SENTRY_DSN set, errors also go to
 * Sentry; without it (local development) they are only logged. The
 * observability modules use Node.js APIs, so they load only in the Node.js
 * runtime.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME !== "nodejs" || !process.env.SENTRY_DSN) return;
  const [Sentry, { setErrorTracker }] = await Promise.all([
    import("@sentry/node"),
    import("@/observability/errors"),
  ]);
  Sentry.init({
    dsn: process.env.SENTRY_DSN,
    environment: process.env.SENTRY_ENVIRONMENT ?? process.env.NODE_ENV,
    // Errors only for now; tracing waits until hosting is set up.
    tracesSampleRate: 0,
    // No personal data: no user details, cookies, headers, bodies or query strings (sign-in links carry tokens).
    dataCollection: {
      userInfo: false,
      cookies: false,
      httpHeaders: false,
      httpBodies: [],
      urlQueryParams: false,
      databaseQueryData: false,
      stackFrameVariables: false,
    },
  });
  setErrorTracker(({ error, tags }) => {
    Sentry.captureException(error, { tags });
  });
}

/** Every error no handler caught, from any page, route or proxy. */
export const onRequestError: Instrumentation.onRequestError = async (error, request, context) => {
  if (process.env.NEXT_RUNTIME !== "nodejs") {
    console.error(JSON.stringify({ level: "error", event: "request.failed", routePath: context.routePath }));
    return;
  }
  const { reportRequestError } = await import("@/observability/errors");
  reportRequestError(error, request, context);
};
