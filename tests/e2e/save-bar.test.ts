import AxeBuilder from "@axe-core/playwright";
import type { Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { adminOrigin, inBrowser } from "./browser";
import { AUTOSAVE_HEADER } from "@/admin/autosave";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** The save bar (#127): autosave to the Draft as typing stops, never live; leaving with unsaved changes asks first. */
const run = Date.now().toString(36);
let cookie = "";
let artistPath = "";

beforeAll(async () => {
  cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
  artistPath = (await send(adminHost, "/midnight-mango/artists", { method: "POST", form: { name: `Save bar ${run}` }, cookie })).headers.location as string;
});

afterAll(async () => {
  if (artistPath) await send(adminHost, `${artistPath}/remove/confirm`, { method: "POST", cookie });
});

let songs = 0;
/** A published Song, so its Draft and what's live can differ. */
async function liveSong() {
  const title = `Song ${run} ${(songs += 1)}`;
  const created = await send(adminHost, `${artistPath}/songs/create`, { form: { title }, cookie });
  const song = (created.headers.location as string).split("?")[0];
  const published = await send(adminHost, `${song}/publish`, { form: { title, writers: "", notes: "", lyrics: "", slug: "" }, cookie });
  expect(published.headers.location).toContain("published");
  return { song, title };
}

const autosave = { [AUTOSAVE_HEADER]: "1" };

describe("autosave", () => {
  it("saves to the Draft in JSON, never to what's live", async () => {
    const { song, title } = await liveSong();
    const saved = await send(adminHost, `${song}/save`, { form: { title: `${title} changed`, writers: "", notes: "", lyrics: "", slug: "" }, cookie, headers: autosave });
    expect(saved.status).toBe(200);
    expect(JSON.parse(saved.body)).toEqual({ saved: true });
    const screen = await send(adminHost, song, { cookie });
    expect(screen.body).toContain("Unpublished changes");
    // Discarding the Draft brings back the live title: autosave never touched it.
    await send(adminHost, `${song}/discard`, { method: "POST", cookie });
    expect((await send(adminHost, song, { cookie })).body).toContain(`value="${title}"`);
  });

  it("answers a refusal with its message in JSON", async () => {
    const { song } = await liveSong();
    const refused = await send(adminHost, `${song}/save`, { form: { title: "", writers: "", notes: "", lyrics: "", slug: "" }, cookie, headers: autosave });
    expect(refused.status).toBe(422);
    expect(JSON.parse(refused.body)).toMatchObject({ field: "title", message: expect.any(String) });
  });
});

/** Typing before the bar is watching counts as the form's starting values: on a slow runner, hydration comes late. */
const barWatching = (page: Page) => page.locator(".save-bar[data-watching]").waitFor();

describe("the save bar in the browser", () => {
  it("saves to the Draft about 2 seconds after typing stops, says so politely, and passes axe", async () => {
    const { song, title } = await liveSong();
    await inBrowser(cookie, async (page) => {
      await page.goto(`${adminOrigin()}${song}`);
      await page.getByRole("textbox", { name: "Notes" }).waitFor();
      await barWatching(page);
      await page.getByLabel("Written by").fill("Damian O'Neill");
      const status = page.getByRole("status").filter({ hasText: "Saved to Draft at" });
      await status.waitFor({ timeout: 10_000 });
      await page.reload();
      expect(await page.getByLabel("Written by").inputValue()).toBe("Damian O'Neill");
      expect(await page.getByText("Unpublished changes").count()).toBeGreaterThan(0);
      expect(await page.getByLabel("Title", { exact: true }).inputValue()).toBe(title);
      const results = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(results.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    });
  });

  it("waits while a field breaks a rule", async () => {
    const { song } = await liveSong();
    await inBrowser(cookie, async (page) => {
      await page.goto(`${adminOrigin()}${song}`);
      await page.getByRole("textbox", { name: "Notes" }).waitFor();
      await barWatching(page);
      await page.getByLabel("Title", { exact: true }).fill("");
      await page.getByRole("status").filter({ hasText: "Not saved to Draft yet" }).waitFor({ timeout: 10_000 });
      await page.reload();
      expect(await page.getByLabel("Title", { exact: true }).inputValue()).not.toBe("");
    });
  });

  it("asks before leaving by a link with changes not saved", async () => {
    const { song } = await liveSong();
    await inBrowser(cookie, async (page) => {
      await page.goto(`${adminOrigin()}${song}`);
      await page.getByRole("textbox", { name: "Notes" }).waitFor();
      await barWatching(page);
      await page.getByLabel("Written by").fill("Someone");
      const asked: string[] = [];
      page.once("dialog", async (dialog) => {
        asked.push(dialog.message());
        await dialog.dismiss();
      });
      await page.locator("main a[href]").first().click();
      expect(asked).toEqual(["You have changes that aren't saved. Leave this page?"]);
      expect(new URL(page.url()).pathname).toBe(song);
    });
  });

  it("doesn't ask when Save draft is used", async () => {
    const { song } = await liveSong();
    await inBrowser(cookie, async (page) => {
      await page.goto(`${adminOrigin()}${song}`);
      await page.getByRole("textbox", { name: "Notes" }).waitFor();
      await barWatching(page);
      await page.getByLabel("Written by").fill("Someone else");
      let asked = false;
      page.on("dialog", async (dialog) => {
        asked = true;
        await dialog.dismiss();
      });
      await page.getByRole("button", { name: "Save draft" }).click();
      await page.waitForURL(/saved=1/);
      expect(asked).toBe(false);
    });
  });
});

describe("date and time boxes", () => {
  it("write the chosen date day first, and the time both ways, under the box", async () => {
    const created = await send(adminHost, `${artistPath}/gigs/create`, {
      form: { slug: "", date: "2027-01-09", time: "19:30", venue: "Ulster Hall", city: "Belfast", country: "UK", status: "on-sale", ticketUrl: "", supportActs: "", setList: "", galleryUrl: "" },
      cookie,
    });
    const gig = (created.headers.location as string).split("?")[0];
    const screen = (await send(adminHost, gig, { cookie })).body;
    expect(screen).toMatch(/id="gig-date-when"[^>]*>Saturday 9 January 2027</);
    expect(screen).toMatch(/id="gig-time-when"[^>]*>19:30 \(7:30pm\)</);
    expect(screen).toMatch(/aria-describedby="[^"]*gig-date-when/);
  });
});
