import { afterEach, describe, expect, it } from "vitest";
import { reportRequestError, setErrorTracker, type TrackedError } from "./errors";
import { runWithLogContext, setLogSink } from "./log";

afterEach(() => {
  setLogSink(null);
  setErrorTracker(null);
});

const request = {
  path: "/midnight-mango/artists?token=abc",
  method: "POST",
  headers: { "x-request-id": "req-9", host: "admin.bandcms.test", cookie: "bandcms_session=secret" },
};
const context = { routerKind: "App Router", routePath: "/admin/[workspace]/artists", routeType: "route" };

describe("reportRequestError", () => {
  it("logs the failure with its request id, route and stack, but not its query string or cookies", () => {
    const lines: Record<string, unknown>[] = [];
    setLogSink((l) => lines.push(JSON.parse(l)));

    reportRequestError(new Error("db down"), request, context);

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({
      level: "error",
      event: "request.failed",
      requestId: "req-9",
      method: "POST",
      path: "/midnight-mango/artists",
      host: "admin.bandcms.test",
      routePath: "/admin/[workspace]/artists",
      routeType: "route",
    });
    expect(lines[0].error).toMatchObject({ message: "db down" });
    expect(JSON.stringify(lines)).not.toContain("secret");
    expect(JSON.stringify(lines)).not.toContain("token=abc");
  });

  it("does not log the token of a private preview link", () => {
    const lines: Record<string, unknown>[] = [];
    setLogSink((l) => lines.push(JSON.parse(l)));

    reportRequestError(new Error("render failed"), { ...request, path: "/_preview/s3cr3t-token" }, context);

    expect(lines[0]).toMatchObject({ path: "/_preview/[redacted]" });
    expect(JSON.stringify(lines)).not.toContain("s3cr3t-token");
  });

  it("sends the error to the error tracker, with the same tags, when one is set up", () => {
    setLogSink(() => {});
    const tracked: TrackedError[] = [];
    setErrorTracker((e) => tracked.push(e));
    const error = new Error("db down");

    reportRequestError(error, request, context);

    expect(tracked).toHaveLength(1);
    expect((tracked[0].error as Error).message).toBe("db down");
    expect(tracked[0].tags).toMatchObject({ requestId: "req-9", routePath: "/admin/[workspace]/artists" });
  });

  it("reports the same error once, even when Next.js passes it on more than once", () => {
    const lines: Record<string, unknown>[] = [];
    setLogSink((l) => lines.push(JSON.parse(l)));
    const error = new Error("db down");

    reportRequestError(error, request, context);
    reportRequestError(error, request, { ...context, routeType: "render" });

    expect(lines).toHaveLength(1);
  });

  it("gives the error tracker a copy without query parameters or email addresses", () => {
    setLogSink(() => {});
    const tracked: TrackedError[] = [];
    setErrorTracker((e) => tracked.push(e));

    reportRequestError(new Error("Failed query: select 1\nparams: dee@example.com,tok"), request, context);

    const sent = tracked[0].error as Error;
    expect(sent).toBeInstanceOf(Error);
    expect(sent.message).toContain("Failed query: select 1");
    expect(JSON.stringify({ m: sent.message, s: sent.stack })).not.toMatch(/dee@example\.com|,tok/);
  });

  it("tags the failure with the Workspace and Site the request had reached", () => {
    const lines: Record<string, unknown>[] = [];
    setLogSink((l) => lines.push(JSON.parse(l)));
    const tracked: TrackedError[] = [];
    setErrorTracker((e) => tracked.push(e));
    runWithLogContext({ requestId: "req-9" }, () => runWithLogContext({ workspaceId: "w1", siteId: "s1" }, () => {}));

    reportRequestError(new Error("boom"), request, context);

    expect(lines[0]).toMatchObject({ requestId: "req-9", workspaceId: "w1", siteId: "s1" });
    expect(tracked[0].tags).toMatchObject({ workspaceId: "w1", siteId: "s1" });
  });

  it("still logs when the error tracker itself fails", () => {
    const lines: Record<string, unknown>[] = [];
    setLogSink((l) => lines.push(JSON.parse(l)));
    setErrorTracker(() => {
      throw new Error("tracker down");
    });

    expect(() => reportRequestError(new Error("db down"), request, context)).not.toThrow();
    expect(lines.map((l) => l.event)).toEqual(["request.failed", "error_tracker.failed"]);
  });
});
