import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";
import { adminOrigin, inBrowser } from "./browser";

/** A Designer lists a previous site's addresses; the Site sends visitors on from them. */
const siteHost = `undertones.${platformDomain}`;
const old = `/old-${Date.now().toString(36)}`;
let cookie = "";
let redirectsPath = "";

describe("Site redirects", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    redirectsPath = `${/href="(\/midnight-mango\/sites\/[0-9a-f-]{36})\/look"/.exec(home.body)![1]}/redirects`;
  });

  afterAll(async () => {
    await send(adminHost, `${redirectsPath}/save`, { method: "POST", form: { redirects: "" }, cookie });
  });

  it("saves the old addresses, which then go on permanently", async () => {
    const screen = await send(adminHost, redirectsPath, { cookie });
    expect(screen.status).toBe(200);
    expect(screen.body).toContain('name="redirects"');

    const saved = await send(adminHost, `${redirectsPath}/save`, { method: "POST", form: { redirects: `${old} | /\n${old}/{slug} | /news/{slug}` }, cookie });
    expect(saved.headers.location).toBe(`${redirectsPath}?saved=1`);
    const moved = await get(siteHost, `${old}/teenage-kicks`);
    expect(moved.status).toBe(308);
    expect(moved.headers.location).toBe("/news/teenage-kicks");
    expect((await send(adminHost, redirectsPath, { cookie })).body).toContain(`${old} | /`);
  });

  it("refuses redirects that can't work, naming the line, and keeps the saved ones", async () => {
    const refused = await send(adminHost, `${redirectsPath}/save`, { method: "POST", form: { redirects: `${old} | /\nnope | /` }, cookie });
    expect(refused.headers.location).toMatch(/\?error=redirect-invalid&field=redirects&detail=2$/);
    const screen = await send(adminHost, refused.headers.location as string, { cookie });
    expect(screen.body).toContain("at line 2 of what was sent");
    expect((await get(siteHost, `${old}/x`)).status).toBe(308);
  });

  it("edits them as rows, keeping notes, naming the row at fault before sending, with Paste many (#262)", async () => {
    await send(adminHost, `${redirectsPath}/save`, { method: "POST", form: { redirects: `# Old shop\n${old} | /` }, cookie });
    await inBrowser(cookie, async (page) => {
      await page.goto(`${adminOrigin()}${redirectsPath}`);
      await page.getByRole("textbox", { name: "Note 1" }).waitFor();
      expect(await page.getByRole("textbox", { name: "Old address (redirect 2)" }).inputValue()).toBe(old);
      await page.getByRole("button", { name: "Add a redirect" }).click();
      const added = page.getByRole("textbox", { name: "Old address (redirect 3)" });
      await expect.poll(() => added.evaluate((input) => input === document.activeElement)).toBe(true);
      await added.fill("no-slash");
      await page.getByRole("textbox", { name: "Goes to (redirect 3)" }).fill("/music");
      await page.getByRole("button", { name: "Save redirects" }).click();
      await page.getByRole("alert").filter({ hasText: "Redirect 3: The old address must start with /." }).waitFor();
      expect(await added.evaluate((input) => input === document.activeElement)).toBe(true);
      await added.fill(`${old}-b`);
      await page.getByText("Paste many").click();
      await page.getByRole("textbox", { name: "Lines to add" }).fill(`${old}-c | /news`);
      await page.getByRole("button", { name: "Add these" }).click();
      await page.getByRole("button", { name: "Remove Note 1" }).click();
      await page.getByRole("button", { name: "Save redirects" }).click();
      await page.waitForURL(/\?saved=1$/);
    });
    const saved = (await send(adminHost, redirectsPath, { cookie })).body;
    expect(saved).toContain(`${old} | /\n${old}-b | /music\n${old}-c | /news`);
    expect(saved).not.toContain("Old shop");
  });
});
