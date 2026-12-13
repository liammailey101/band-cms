import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** Site analytics (#189) against the real app: a person's page view is counted, a bot's and a prefetch's are not (previews are skipped in src/analytics/count-page-view.ts). */
const siteHost = `undertones.${platformDomain}`;
const FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
let cookie = "";
let analyticsPath = "";
let siteId = "";

/** The screen's total for "Visitors" or "Page views", and its most viewed addresses. */
async function screen() {
  const page = await send(adminHost, `${analyticsPath}?days=7`, { cookie });
  expect(page.status).toBe(200);
  const total = (label: string) => Number(new RegExp(`${label}</dt><dd[^>]*>([\\d,]+)</dd>`).exec(page.body)![1].replace(/,/g, ""));
  return { pageViews: total("Page views"), body: page.body };
}

/** The count is written just after the response, so give it a moment. */
async function settle() {
  await new Promise((resolve) => setTimeout(resolve, 500));
}

describe("Site analytics", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})\/theme"/.exec(home.body)![1];
    analyticsPath = `${sitePath}/analytics`;
    // Analytics come with Plus: put the Site on it, as an owner does on the Billing screen.
    siteId = sitePath.split("/").at(-1)!;
    const plus = await send(adminHost, "/midnight-mango/billing/plan", { method: "POST", form: { site: siteId, plan: "plus" }, cookie });
    expect(plus.headers.location).toBe("/midnight-mango/billing?plan=1#sites");
  });

  afterAll(async () => {
    await send(adminHost, "/midnight-mango/billing/plan", { method: "POST", form: { site: siteId, plan: "standard", confirm: "1" }, cookie });
  });

  it("counts a person's page view, with where they came from, without setting a cookie", async () => {
    const before = await screen();
    const path = `/?from=analytics-${Date.now().toString(36)}`;
    const viewed = await send(siteHost, path, { headers: { "user-agent": FIREFOX, referer: "https://www.instagram.com/theundertones/", "x-real-ip": "203.0.113.77" } });
    expect(viewed.status).toBe(200);
    expect(String(viewed.headers["set-cookie"] ?? "")).not.toMatch(/visitor|analytics/i);
    await settle();

    const after = await screen();
    expect(after.pageViews).toBe(before.pageViews + 1);
    expect(after.body).toContain("instagram.com");
  });

  it("stops counting when the Site moves back to Standard, keeping what was counted", async () => {
    await send(adminHost, "/midnight-mango/billing/plan", { method: "POST", form: { site: siteId, plan: "standard", confirm: "1" }, cookie });
    const before = await screen();
    expect(before.body).toContain("Visits to this Site are not being counted");
    await send(siteHost, "/", { headers: { "user-agent": FIREFOX } });
    await settle();
    expect((await screen()).pageViews).toBe(before.pageViews);
    await send(adminHost, "/midnight-mango/billing/plan", { method: "POST", form: { site: siteId, plan: "plus" }, cookie });
  });

  it("counts ticket and Listen clicks the browser pings from the Site's own page, once per visitor and link", async () => {
    // As a browser pings from an HTTPS page to another site: Ping-To and Sec-Fetch-Site, no Ping-From.
    const run = Date.now().toString(36);
    const ping = (action: string, extra: Record<string, string> = {}) =>
      send(siteHost, `/_count/${action}`, {
        method: "POST",
        form: { ping: "PING" },
        headers: { "ping-to": `https://tickets.example/${run}`, "sec-fetch-site": "same-origin", "user-agent": FIREFOX, "x-real-ip": "203.0.113.88", ...extra },
      });
    const count = async (label: string) => Number(new RegExp(`${label}</th><td[^>]*>([\\d,]+)</td>`).exec((await screen()).body)![1].replace(/,/g, ""));
    const [tickets, listens] = [await count("Ticket clicks"), await count("Listen clicks")];
    expect((await ping("ticket-click")).status).toBe(204);
    await ping("ticket-click"); // the same visitor and link again
    await ping("listen-click");
    await ping("ticket-click", { "sec-fetch-site": "cross-site", "x-real-ip": "203.0.113.89" });
    await ping("ticket-click", { "ping-from": "https://evil.example/", "x-real-ip": "203.0.113.90" });
    expect((await ping("page-view")).status).toBe(204);
    await settle();
    expect(await count("Ticket clicks")).toBe(tickets + 1);
    expect(await count("Listen clicks")).toBe(listens + 1);

    const workspace = await send(adminHost, "/midnight-mango/analytics?days=7&sort=ticket-click", { cookie });
    expect(workspace.status).toBe(200);
    expect(workspace.body).toContain(`${analyticsPath}?days=7`);
    expect(workspace.body).toContain('aria-sort="descending"');
  });

  it("leaves out bots and prefetches", async () => {
    const before = await screen();
    await send(siteHost, "/", { headers: { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" } });
    await send(siteHost, "/", { headers: { "user-agent": FIREFOX, "sec-purpose": "prefetch" } });
    await settle();
    expect((await screen()).pageViews).toBe(before.pageViews);
  });
});
