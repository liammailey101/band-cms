import { afterEach, describe, expect, it } from "vitest";
import { addLogContext, log, runWithLogContext, setLogSink } from "./log";

function captured() {
  const lines: Record<string, unknown>[] = [];
  setLogSink((line) => lines.push(JSON.parse(line)));
  return lines;
}

afterEach(() => setLogSink(null));

describe("log", () => {
  it("writes one JSON event per line with time, level and a stable event name", () => {
    const lines = captured();

    log.info("admin.artist.created", { artistId: "a1" });

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: "info", event: "admin.artist.created", artistId: "a1" });
    expect(new Date(lines[0].time as string).toString()).not.toBe("Invalid Date");
  });

  it("tags every event with the context of the request it happens in", async () => {
    const lines = captured();

    await runWithLogContext({ requestId: "req-1", workspaceId: "w1" }, async () => {
      addLogContext({ siteId: "s1" });
      await Promise.resolve();
      log.info("site.page.served");
    });
    log.info("outside");

    expect(lines[0]).toMatchObject({ requestId: "req-1", workspaceId: "w1", siteId: "s1" });
    expect(lines[1].requestId).toBeUndefined();
  });

  it("keeps the context of concurrent requests apart", async () => {
    const lines = captured();
    const tick = () => new Promise((r) => setTimeout(r, 1));

    await Promise.all(
      ["a", "b"].map((id) =>
        runWithLogContext({ requestId: id }, async () => {
          await tick();
          log.info("work", { me: id });
        }),
      ),
    );

    for (const line of lines) expect(line.requestId).toBe(line.me);
  });

  it("records an error's name, message and stack", () => {
    const lines = captured();

    log.error("request.failed", new TypeError("boom"), { path: "/x" });

    expect(lines[0]).toMatchObject({ level: "error", event: "request.failed", path: "/x" });
    expect(lines[0].error).toMatchObject({ name: "TypeError", message: "boom" });
    expect((lines[0].error as { stack: string }).stack).toContain("log.test.ts");
  });

  it("never writes tokens, cookies or email addresses", () => {
    const lines = captured();

    log.info("auth.sign_in.requested", {
      email: "dee@example.com",
      token: "secret-token-value",
      sessionToken: "another-secret",
      cookie: "bandcms_session=abc",
      note: "sent to dee@example.com",
    });
    log.error("request.failed", new Error("No account for dee@example.com"));

    const text = JSON.stringify(lines);
    expect(text).not.toContain("dee@example.com");
    expect(text).not.toContain("secret-token-value");
    expect(text).not.toContain("another-secret");
    expect(text).not.toContain("bandcms_session=abc");
    expect(lines[0].email).toBe("[redacted]");
  });

  it("drops query parameter values that database errors quote", () => {
    const lines = captured();
    const error = new Error('Failed query: select * from staff where token_hash = $1\nparams: abc123secret');

    log.error("request.failed", error);

    expect(JSON.stringify(lines)).not.toContain("abc123secret");
    expect((lines[0].error as { message: string }).message).toContain("Failed query: select * from staff");
  });

  it("drops every parameter value, even ones containing line breaks", () => {
    const lines = captured();
    const error = new Error("Failed query: insert into notes values ($1, $2)\nparams: first line\nsecond-secret,third");

    log.error("request.failed", error);

    expect(JSON.stringify(lines)).not.toContain("second-secret");
    expect((lines[0].error as { stack: string }).stack).toContain("log.test.ts");
  });

  it("does not let fields overwrite the event, level or time", () => {
    const lines = captured();

    log.info("real.event", { event: "fake", level: "error", time: "never" });

    expect(lines[0]).toMatchObject({ event: "real.event", level: "info" });
    expect(lines[0].time).not.toBe("never");
  });
});
