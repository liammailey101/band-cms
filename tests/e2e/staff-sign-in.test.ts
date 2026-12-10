import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { get, platformDomain, send, type HttpResponse } from "./http";

/**
 * Staff sign-in against the real app on the seeded database. The app writes
 * the emails it sends to EMAIL_OUTBOX_DIR, which this test reads.
 */
const adminHost = `admin.${platformDomain}`;
const ownerEmail = "owner@midnightmango.test";
const outboxDir = process.env.EMAIL_OUTBOX_DIR ?? ".outbox";

async function latestLinkFor(email: string) {
  const lines = (await readFile(path.join(outboxDir, "outbox.jsonl"), "utf8")).trim().split("\n");
  const sent = lines.map((l) => JSON.parse(l) as { to: string; link: string });
  const mine = sent.filter((m) => m.to === email);
  return new URL(mine[mine.length - 1].link);
}

function sessionCookie(res: HttpResponse) {
  const setCookie = [res.headers["set-cookie"] ?? []].flat();
  return setCookie.find((c) => c.startsWith("bandcms_session="));
}

async function requestLink() {
  const res = await send(adminHost, "/midnight-mango/sign-in/send", { form: { email: ownerEmail } });
  expect(res.status).toBe(303);
  expect(res.headers.location).toBe("/midnight-mango/sign-in?sent=1");
  return latestLinkFor(ownerEmail);
}

describe("Staff sign-in", () => {
  it("shows each Workspace its own sign-in page", async () => {
    const res = await get(adminHost, "/midnight-mango/sign-in");

    expect(res.status).toBe(200);
    expect(res.body).toContain("Sign in to Midnight Mango");
  });

  it("has no sign-in page for a Workspace that does not exist", async () => {
    expect((await get(adminHost, "/nobody/sign-in")).status).toBe(404);
  });

  it("sends signed-out visitors from the admin home to the sign-in page", async () => {
    const res = await get(adminHost, "/midnight-mango");

    expect([303, 307]).toContain(res.status);
    expect(res.headers.location).toMatch(/\/midnight-mango\/sign-in$/);
    expect(res.body).not.toContain("Signed in as");
  });

  it("does not let a made-up session cookie in", async () => {
    const res = await send(adminHost, "/midnight-mango", { cookie: "bandcms_session=made-up" });

    expect([303, 307]).toContain(res.status);
  });

  it("signs the owner in by emailed link, once, and out again", async () => {
    const link = await requestLink();
    expect(link.host).toBe(adminHost + (link.port ? `:${link.port}` : ""));
    expect(link.pathname).toBe("/midnight-mango/sign-in/verify");

    // Opening the link alone does not use it up.
    const landing = await get(adminHost, link.pathname + link.search);
    expect(landing.status).toBe(200);
    const token = link.searchParams.get("token")!;

    const confirm = await send(adminHost, "/midnight-mango/sign-in/confirm", { form: { token } });
    expect(confirm.status).toBe(303);
    expect(confirm.headers.location).toBe("/midnight-mango");
    const cookie = sessionCookie(confirm);
    expect(cookie).toMatch(/Path=\/midnight-mango(;|$)/);
    expect(cookie).toMatch(/HttpOnly/i);
    const cookiePair = cookie!.split(";")[0];

    const home = await send(adminHost, "/midnight-mango", { cookie: cookiePair });
    expect(home.status).toBe(200);
    expect(home.body).toContain(`Signed in as ${ownerEmail}`);
    expect(home.body).toContain("The Undertones");

    // The link cannot be used a second time.
    const reuse = await send(adminHost, "/midnight-mango/sign-in/confirm", { form: { token } });
    expect(reuse.headers.location).toBe("/midnight-mango/sign-in?failed=1");
    expect(sessionCookie(reuse)).toBeUndefined();

    const signOut = await send(adminHost, "/midnight-mango/sign-out", {
      method: "POST",
      cookie: cookiePair,
    });
    expect(signOut.headers.location).toBe("/midnight-mango/sign-in");
    const after = await send(adminHost, "/midnight-mango", { cookie: cookiePair });
    expect([303, 307]).toContain(after.status);
  });

  it("refuses sign-in forms posted from another site", async () => {
    const res = await send(adminHost, "/midnight-mango/sign-in/confirm", {
      form: { token: "anything" },
      origin: "https://evil.example",
    });

    expect(res.status).toBe(403);
  });

  it("does not say whether an address has an account", async () => {
    const res = await send(adminHost, "/midnight-mango/sign-in/send", {
      form: { email: "stranger@example.com" },
    });

    expect(res.headers.location).toBe("/midnight-mango/sign-in?sent=1");
  });
});
