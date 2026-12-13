import { beforeAll, describe, expect, it } from "vitest";
import { platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** Site analytics (#189) against the real app: a person's page view is counted, a bot's and a prefetch's are not (previews are skipped in src/analytics/count-page-view.ts). */
const siteHost = `undertones.${platformDomain}`;
const FIREFOX = "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:133.0) Gecko/20100101 Firefox/133.0";
let cookie = "";
let analyticsPath = "";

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
    analyticsPath = `${/href="(\/midnight-mango\/sites\/[0-9a-f-]{36})\/theme"/.exec(home.body)![1]}/analytics`;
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

  it("leaves out bots and prefetches", async () => {
    const before = await screen();
    await send(siteHost, "/", { headers: { "user-agent": "Mozilla/5.0 (compatible; Googlebot/2.1; +http://www.google.com/bot.html)" } });
    await send(siteHost, "/", { headers: { "user-agent": FIREFOX, "sec-purpose": "prefetch" } });
    await settle();
    expect((await screen()).pageViews).toBe(before.pageViews);
  });
});
