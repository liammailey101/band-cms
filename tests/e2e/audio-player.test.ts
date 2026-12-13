import AxeBuilder from "@axe-core/playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { inBrowser, siteOrigin } from "./browser";
import { platformDomain, send } from "./http";
import { uploadReadyPhoto, uploadWav } from "./media";
import { adminHost, signInAs } from "./outbox";

/** The Audio player (#185): in the Site frame of a Plus Site, it keeps playing as the visitor moves between Pages. */
const run = Date.now().toString(36);
const subdomain = `player-${run}`;
const host = `${subdomain}.${platformDomain}`;
let cookie = "";
let artistPath = "";
let sitePath = "";

const post = (path: string, form: Record<string, string | string[]> = {}) => send(adminHost, path, { method: "POST", form, cookie });

async function publishPage(slug: string, type: string, settings: Record<string, string>) {
  const builder = (await post(`${sitePath}/pages`, { title: slug, slug })).headers.location as string;
  await post(`${builder}/components`, { type });
  const componentId = /id="c-([0-9a-f-]{36})"/.exec((await send(adminHost, builder, { cookie })).body)![1];
  await post(`${builder}/components/${componentId}`, settings);
  expect((await post(`${builder}/publish`)).headers.location).toBe(`${builder}?published=1`);
}

describe("the Audio player", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    artistPath = (await post("/midnight-mango/artists", { name: `Player check ${run}` })).headers.location as string;
    await post(`${artistPath}/sites`, { name: subdomain, subdomain });
    sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec((await send(adminHost, artistPath, { cookie })).body)![1];
    await givenPlus(sitePath);

    const kicks = await uploadWav(cookie, artistPath, `kicks-${run}.wav`);
    const confessions = await uploadWav(cookie, artistPath, `confessions-${run}.wav`);
    const release = {
      title: "Teenage Kicks EP",
      slug: "",
      type: "ep",
      releaseDate: "1978-09-01",
      label: "",
      artwork: await uploadReadyPhoto(cookie, artistPath),
      trackTitle: ["Teenage Kicks", "True Confessions", "Smarter Than U"],
      trackLength: ["", "", ""],
      trackLyrics: ["", "", ""],
      trackAudio: [kicks, confessions, ""],
      trackAudioPart: ["full", "clip", "full"],
    };
    const editor = ((await post(`${artistPath}/releases/create`, release)).headers.location as string).split("?")[0];
    expect((await post(`${editor}/publish`, release)).headers.location).toBe(`${editor}?published=1`);
    const layout = (await post(`${sitePath}/detail-layouts`, { contentType: "release" })).headers.location as string;
    expect((await post(`${layout}/publish`)).headers.location).toBe(`${layout}?published=1`);
    await publishPage("about", "rich-text", { blocks: "From Derry." });

    // The Site frame: links in its header, and the player.
    const frame = (await post(`${sitePath}/frame`)).headers.location as string;
    const headerId = /id="c-([0-9a-f-]{36})"/.exec((await send(adminHost, frame, { cookie })).body)![1];
    await post(`${frame}/components/${headerId}`, { navigation: "Music | /releases/teenage-kicks-ep\nAbout | /about", shopLabel: "", shopLink: "" });
    await post(`${frame}/components`, { type: "audio-player" });
    expect((await post(`${frame}/publish`)).headers.location).toBe(`${frame}?published=1`);
  });

  afterAll(async () => {
    if (artistPath) await post(`${artistPath}/remove/confirm`);
  });

  it("plays only when pressed, takes tracks from Release pages, and keeps playing across Pages", async () => {
    await inBrowser(cookie, async (page) => {
      await page.goto(`${siteOrigin(host)}/about`);
      const player = page.getByRole("region", { name: "Audio player" });
      await player.getByRole("button", { name: "Play Teenage Kicks" }).waitFor();
      // Nothing plays by itself (WCAG 1.4.2).
      expect(await page.evaluate(() => [...document.querySelectorAll("audio")].length)).toBe(0);
      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);

      await page.getByRole("link", { name: "Music", exact: true }).first().click();
      await page.waitForURL(/\/releases\/teenage-kicks-ep$/);
      // The clip, from the tracklist: the player shows and plays it.
      await page.getByRole("button", { name: "Play True Confessions (clip)" }).first().click();
      await player.getByRole("button", { name: "Pause True Confessions (clip)" }).waitFor();
      await page.evaluate(() => ((window as unknown as { stayedHere: boolean }).stayedHere = true));

      await page.getByRole("link", { name: "About", exact: true }).first().click();
      await page.waitForURL(/\/about$/);
      await page.getByText("From Derry.").waitFor();
      // The same page, not a new one: the audio carried on.
      expect(await page.evaluate(() => (window as unknown as { stayedHere?: boolean }).stayedHere)).toBe(true);
      await player.getByRole("button", { name: "Pause True Confessions (clip)" }).waitFor();
      await expect.poll(() => page.evaluate(() => document.activeElement?.id)).toBe("main");
      // The new Page's title, as a new page load would give (read out by screen readers).
      await expect.poll(() => page.title()).toBe("about");
      const playingAxe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(playingAxe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);

      await player.getByRole("button", { name: "Previous track" }).click();
      await player.getByRole("button", { name: /^(Play|Pause) Teenage Kicks$/ }).waitFor();
      await player.getByRole("button", { name: /^Pause Teenage Kicks$/ }).click();
      await player.getByRole("button", { name: "Play Teenage Kicks" }).waitFor();
      await expect(player.getByRole("slider", { name: "Volume" }).count()).resolves.toBe(1);
    });
  });

  it("is not shown on a Standard Site, and is listed before moving to Standard", async () => {
    const siteId = siteIdOf(sitePath);
    const asked = (await post("/midnight-mango/billing/plan", { site: siteId, plan: "standard" })).headers.location as string;
    expect((await send(adminHost, asked, { cookie })).body).toContain("Audio player");
    await post("/midnight-mango/billing/plan", { site: siteId, plan: "standard", confirm: "1" });
    await inBrowser(cookie, async (page) => {
      await page.goto(`${siteOrigin(host)}/about`);
      await page.getByText("From Derry.").waitFor();
      await page.waitForLoadState("networkidle");
      expect(await page.locator(".c-audio-player").count()).toBe(0);
    });
  });
});

/** The Site's id, from its admin path. */
const siteIdOf = (path: string) => path.split("/").pop()!;

/** Puts the Site on Plus. */
async function givenPlus(path: string) {
  expect((await post("/midnight-mango/billing/plan", { site: siteIdOf(path), plan: "plus" })).headers.location).toBe("/midnight-mango/billing?plan=1#sites");
}
