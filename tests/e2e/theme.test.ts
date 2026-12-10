import { beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** A Designer-capable owner changes the Theme, previews it on the Site, then publishes it. */
const siteHost = `undertones.${platformDomain}`;
// A dark colour unique to this run, so each run saves a real change.
const primary = `#${[0, 6, 12].map((shift) => ((Date.now() >> shift) % 0x40).toString(16).padStart(2, "0")).join("")}`;
let cookie = "";
let themePath = "";

const tokens = {
  background: "#ffffff",
  surface: "#f5f5f4",
  text: "#1c1917",
  mutedText: "#57534e",
  primary,
  onPrimary: "#ffffff",
  link: "#1d4ed8",
  headingFont: "playfair-display",
  bodyFont: "system",
  spacing: "8",
  radius: "4",
  buttonStyle: "solid",
};

function post(path: string, form: Record<string, string> = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

describe("theming a Site", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    themePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36}\/theme)"/.exec(home.body)![1];
  });

  it("emits the Site's CSS in four cascade layers, in their fixed order", async () => {
    const page = await get(siteHost, "/");
    const css = /<style[^>]*>([\s\S]*?)<\/style>/.exec(page.body)?.[1] ?? "";

    expect(css.startsWith("@layer reset, components, theme, custom;")).toBe(true);
    expect(css.indexOf("@layer reset {")).toBeLessThan(css.indexOf("@layer components {"));
    expect(css.indexOf("@layer components {")).toBeLessThan(css.indexOf("@layer theme {"));
    expect(css.indexOf("@layer theme {")).toBeLessThan(css.indexOf("@layer custom {"));
  });

  it("saves tokens as a version that only the preview shows, until published", async () => {
    const saved = await post(`${themePath}/save`, tokens);
    expect(saved.headers.location).toBe(`${themePath}?saved=1`);
    expect((await get(siteHost, "/")).body).not.toContain(`--bc-color-primary: ${primary};`);

    const preview = await post(`${themePath}/preview`);
    const previewPage = await get(siteHost, new URL(preview.headers.location as string).pathname);
    expect(previewPage.body).toContain(`--bc-color-primary: ${primary};`);
    expect(previewPage.body).toContain("fonts.bunny.net/css?family=playfair-display:400,700");

    const screenBefore = await send(adminHost, themePath, { cookie });
    const version = /name="version" value="(\d+)"/.exec(screenBefore.body)![1];
    expect((await post(`${themePath}/publish`, { version })).headers.location).toBe(`${themePath}?published=1`);
    const live = await get(siteHost, "/");
    expect(live.body).toContain(`--bc-color-primary: ${primary};`);
    expect(live.body).toContain(`--bc-font-heading: "Playfair Display", serif;`);

    const screen = await send(adminHost, themePath, { cookie });
    expect(screen.body).toMatch(/Version \d+ is live\./);
  });

  it("says when a save changed nothing", async () => {
    expect((await post(`${themePath}/save`, tokens)).headers.location).toBe(`${themePath}?unchanged=1`);
  });

  it("refuses unreadable colours and says which one", async () => {
    const refused = await post(`${themePath}/save`, { ...tokens, text: "#dddddd" });

    expect(refused.headers.location).toBe(`${themePath}?error=theme-contrast&field=text`);
  });
});
