import sharp from "sharp";
import { chromium, type Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseUrl, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/**
 * Media tags: photos and videos need one; a tag the same apart from case or punctuation is the
 * existing tag; a close one asks first. The Tags screen renames, merges and deletes.
 */
const run = Date.now().toString(36);
const port = baseUrl.port ? `:${baseUrl.port}` : "";
const admin = (path: string) => `${baseUrl.protocol}//${adminHost}${port}${path}`;
let browser: Browser;
let cookie = "";
let artistPath = "";
let library = "";
async function upload(name: string, tags?: string, extra: Record<string, string> = {}) {
  const bytes = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#335577" } }).png().toBuffer();
  const form = new FormData();
  form.append("file", new File([new Uint8Array(bytes)], name, { type: "image/png" }));
  if (tags !== undefined) form.append("tags", tags);
  for (const [key, value] of Object.entries(extra)) form.append(key, value);
  return send(adminHost, `${library}/upload`, { method: "POST", multipart: form, cookie });
}


beforeAll(async () => {
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    args: [`--host-resolver-rules=MAP *.${platformDomain} ${baseUrl.hostname}`],
  });
  cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
  artistPath = (await send(adminHost, "/midnight-mango/artists", { method: "POST", form: { name: `Tags ${run}` }, cookie })).headers.location as string;
  library = `${artistPath}/media`;
});

afterAll(async () => {
  if (artistPath) await send(adminHost, `${artistPath}/remove/confirm`, { method: "POST", cookie });
  await browser?.close();
});

describe("tagging media", () => {
  it("refuses a photo with no tag, and uses an existing tag typed in other capitals", async () => {
    const refused = await upload("bare.png", "");
    expect(refused.headers.location).toContain("error=tags-missing");
    expect((await send(adminHost, refused.headers.location as string, { cookie })).body).toContain("Add at least one tag.");

    expect((await upload("first.png", "Live Shots, 1979")).headers.location).toContain(`${library}?uploaded=1&added=`);
    await upload("second.png", "live-shots");
    const tagged = await send(adminHost, `${library}?tag=live+shots`, { cookie });
    expect(tagged.body).toContain("Showing all 2 items");
  });

  it("asks before creating a tag close to an existing one, and creates it when told to", async () => {
    const close = await upload("third.png", "live shot");
    expect(close.headers.location).toContain("error=tag-similar");
    const asked = await send(adminHost, close.headers.location as string, { cookie });
    expect(asked.body).toContain("There&#x27;s already a tag “live shots”, close to “live shot”.");

    expect((await upload("third.png", "live shot", { createSimilar: "on" })).headers.location).toContain(`${library}?uploaded=1&added=`);
  });

  it("renames, merges and deletes tags on the Tags screen, moving every item", async () => {
    const screen = await send(adminHost, `${library}/tags`, { cookie });
    const idOf = (body: string, name: string) => new RegExp(`id="tag-([0-9a-f-]{36})"><td[^>]*>${name}<`).exec(body)![1];
    const liveShot = idOf(screen.body, "live shot");
    const liveShots = idOf(screen.body, "live shots");

    await send(adminHost, `${library}/tags/${liveShots}`, { method: "POST", form: { action: "rename", name: "On Stage" }, cookie });
    const merged = await send(adminHost, `${library}/tags/${liveShot}`, { method: "POST", form: { action: "merge", into: liveShots }, cookie });
    expect(merged.headers.location).toContain("done=merge");
    const after = await send(adminHost, `${library}/tags`, { cookie });
    expect(after.body).toContain(">on stage<");
    expect(after.body).toContain("3 items");
    expect(after.body).not.toContain(">live shot<");

    const inUse = await send(adminHost, `${library}/tags/${liveShots}`, { method: "POST", form: { action: "delete" }, cookie });
    expect((await send(adminHost, inUse.headers.location as string, { cookie })).body).toContain("Only tags no media has can be deleted.");
  });

  it("suggests the Artist's tags while typing, and asks about a close one in place", async () => {
    const page = await (await browser.newContext()).newPage();
    const [name, value] = cookie.split("=");
    await page.context().addCookies([{ name, value, domain: adminHost, path: "/midnight-mango" }]);
    await page.goto(admin(`${library}?upload=1`));
    const tags = page.getByRole("combobox", { name: "Tags for these files" });
    await tags.fill("on");
    await expect.poll(() => page.getByRole("option", { name: "on stage (3)" }).count()).toBe(1);
    await tags.press("ArrowDown");
    await tags.press("Enter");
    await expect.poll(() => page.getByRole("button", { name: "Remove tag on stage" }).count()).toBe(1);

    await tags.fill("on stages");
    await tags.press("Enter");
    const useExisting = page.getByRole("button", { name: "Use on stage" });
    await expect.poll(() => useExisting.evaluate((button) => button === document.activeElement)).toBe(true);
    await page.getByRole("button", { name: "Create on stages as a new tag" }).click();
    await expect.poll(() => page.getByRole("button", { name: "Remove tag on stages" }).count()).toBe(1);
    await page.close();
  });
});
