import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseUrl, platformDomain, send } from "./http";
import { adminHost, latestLinkFor } from "./outbox";

/**
 * Signing in by emailed link in a real browser, as Staff do: the HTTP tests
 * post the form themselves, which skips what the browser adds (its Origin
 * header follows the page's referrer policy).
 */
const ownerEmail = "owner@midnightmango.test";
let browser: Browser;

beforeAll(async () => {
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    args: [`--host-resolver-rules=MAP *.${platformDomain} ${baseUrl.hostname}`],
  });
});

afterAll(async () => {
  await browser?.close();
});

describe("signing in by emailed link in a browser", () => {
  it("lands on the link, presses Sign in, and arrives signed in", async () => {
    await send(adminHost, "/midnight-mango/sign-in/send", { form: { email: ownerEmail } });
    const link = await latestLinkFor(ownerEmail);
    const context = await browser.newContext();
    const page = await context.newPage();

    // The HTTP helper's requests carry no port, so neither does the link: open its address on the running app.
    const port = baseUrl.port ? `:${baseUrl.port}` : "";
    const landing = await page.goto(`${baseUrl.protocol}//${adminHost}${port}${link.pathname}${link.search}`);
    expect(landing?.status()).toBe(200);
    await page.getByRole("button", { name: "Sign in" }).click();
    await page.waitForURL((url) => url.pathname === "/midnight-mango", { timeout: 10_000 });

    await page.getByText(`Signed in as ${ownerEmail}`).waitFor({ timeout: 5_000 });
    await context.close();
  });
});
