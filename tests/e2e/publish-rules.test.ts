import AxeBuilder from "@axe-core/playwright";
import { eq } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../../src/db/client";
import { gigs } from "../../src/db/schema";
import { adminOrigin, inBrowser } from "./browser";
import { send } from "./http";
import { uploadReadyPhoto } from "./media";
import { adminHost, signInAs } from "./outbox";

/** What Content needs to be published (#121): refused with every problem at once; live items that lack it show Needs attention. */
const run = Date.now().toString(36);
let cookie = "";
let artistPath = "";
const db = createDb(process.env.DATABASE_URL!);

beforeAll(async () => {
  cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
  artistPath = (await send(adminHost, "/midnight-mango/artists", { method: "POST", form: { name: `Rules ${run}` }, cookie })).headers.location as string;
});

afterAll(async () => {
  if (artistPath) await send(adminHost, `${artistPath}/remove/confirm`, { method: "POST", cookie });
});

const gig = { slug: "", date: "2027-01-09", time: "", venue: `Rules Hall ${run}`, city: "Belfast", country: "UK", status: "on-sale", ticketUrl: "https://tickets.example.com", supportActs: "", setList: "", galleryUrl: "" };

describe("publish rules", () => {
  it("refuse to publish a News post with every problem in the summary", async () => {
    const created = await send(adminHost, `${artistPath}/news/create`, { form: { title: `Rules ${run}` }, cookie });
    const post = (created.headers.location as string).split("?")[0];
    const refused = await send(adminHost, `${post}/publish`, { form: { title: `Rules ${run}`, slug: "", summary: "", body: "", coverImage: "", tags: "", author: "", goLiveAt: "" }, cookie });
    const back = new URL(refused.headers.location as string, "http://x");
    expect(back.searchParams.get("error")).toBe("news-body-missing");
    const screen = await send(adminHost, `${back.pathname}${back.search}`, { cookie });
    expect(screen.body).toContain("Write the text of the post.");
    expect(screen.body).toContain("Choose a cover photo.");
    // Saving the Draft needs only the title.
    expect((await send(adminHost, `${post}/save`, { form: { title: `Rules ${run}`, slug: "", summary: "", body: "", coverImage: "", tags: "", author: "" }, cookie })).headers.location).toContain("saved=1");

    const cover = await uploadReadyPhoto(cookie, artistPath);
    const published = await send(adminHost, `${post}/publish`, { form: { title: `Rules ${run}`, slug: "", summary: "", body: "Loud.", coverImage: cover, tags: "", author: "", goLiveAt: "" }, cookie });
    expect(published.headers.location).toBe(`${post}?published=1`);
  });

  it("show a live Gig that lacks something as Needs attention, in the list (with its filter) and on its screen, and keep it live", async () => {
    const created = await send(adminHost, `${artistPath}/gigs/create`, { form: gig, cookie });
    const item = (created.headers.location as string).split("?")[0];
    expect((await send(adminHost, `${item}/publish`, { form: gig, cookie })).headers.location).toBe(`${item}?published=1`);
    // As if moved across from the old site: on sale with no ticket link.
    await db.update(gigs).set({ ticketUrl: null }).where(eq(gigs.id, item.split("/").pop()!));

    const list = await send(adminHost, `${artistPath}/gigs?status=attention`, { cookie });
    expect(list.body).toContain(`Rules Hall ${run}`);
    expect(list.body).toMatch(/data-slot="badge"[^>]*>Needs attention</);
    expect(list.body).toMatch(/data-slot="badge"[^>]*>Published</);
    const screen = await send(adminHost, item, { cookie });
    expect(screen.body).toContain("Add the ticket link, or change the status from On sale.");

    await inBrowser(cookie, async (page) => {
      await page.goto(`${adminOrigin()}${item}`);
      await page.getByText("Needs attention").first().waitFor();
      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
    });
  });
});
