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

/** The address of the Site stylesheet a page links to. */
async function siteCssHref(host: string, path = "/") {
  const page = await get(host, path);
  expect(page.body).not.toContain("@layer reset");
  const href = /<link rel="stylesheet" href="(\/_site\.css\?h=[0-9a-f]+)"/.exec(page.body)?.[1];
  if (!href) throw new Error("The page links to no Site stylesheet");
  return href;
}

/** The Site's stylesheet, from the address the page links to. */
async function siteCss(host: string, path = "/") {
  return (await get(host, await siteCssHref(host, path))).body;
}

describe("theming a Site", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    themePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36}\/theme)"/.exec(home.body)![1];
  });

  it("serves the Site's CSS as a stylesheet browsers keep, in four cascade layers in their fixed order", async () => {
    const sheet = await get(siteHost, await siteCssHref(siteHost));
    expect(sheet.headers["content-type"]).toBe("text/css; charset=utf-8");
    // The address changes whenever the CSS does, so browsers may keep it.
    expect(sheet.headers["cache-control"]).toBe("public, max-age=31536000, immutable");
    expect((await get(siteHost, "/_site.css?h=0000")).headers["cache-control"]).toBe("no-cache");
    const css = sheet.body;

    expect(css.startsWith("@layer reset, components, theme, custom;")).toBe(true);
    expect(css.indexOf("@layer reset {")).toBeLessThan(css.indexOf("@layer components {"));
    expect(css.indexOf("@layer components {")).toBeLessThan(css.indexOf("@layer theme {"));
    expect(css.indexOf("@layer theme {")).toBeLessThan(css.indexOf("@layer custom {"));
  });

  it("marks every Page with its address and section for custom CSS, and lists those hooks on the Theme screen", async () => {
    expect((await get(siteHost, "/")).body).toContain('<div class="bc-page" data-page="/" data-section="">');
    const screen = (await send(adminHost, themePath, { cookie })).body;
    expect(screen).toContain("[data-section=&quot;tour-dates&quot;]");
    expect(screen).toContain("[data-item=&quot;news&quot;]");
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
    const hrefBefore = await siteCssHref(siteHost);
    expect((await post(`${themePath}/publish`, { version })).headers.location).toBe(`${themePath}?published=1`);
    // Publishing gives the stylesheet a new address, so visitors get the new look at once.
    expect(await siteCssHref(siteHost)).not.toBe(hrefBefore);
    const live = await siteCss(siteHost);
    expect(live).toContain(`--bc-color-primary: ${primary};`);
    expect(live).toContain(`--bc-font-heading: "Playfair Display", serif;`);

    const screen = await send(adminHost, themePath, { cookie });
    expect(screen.body).toMatch(/Version \d+ is live\./);
  });

  it("says when a save changed nothing", async () => {
    expect((await post(`${themePath}/save`, tokens)).headers.location).toBe(`${themePath}?unchanged=1`);
  });

  it("refuses unreadable colours and says which one", async () => {
    const refused = await post(`${themePath}/save`, { ...tokens, text: "#dddddd", headingText: "#111111" });

    expect(refused.headers.location).toBe(`${themePath}?error=theme-contrast&field=text`);
  });

  it("names every unreadable colour at once", async () => {
    const refused = await post(`${themePath}/save`, { ...tokens, text: "#dddddd", headingText: "#111111", link: "#eeeeee" });

    expect(refused.headers.location).toBe(`${themePath}?error=theme-contrast&field=text&problems=text%3Atheme-contrast%2Clink%3Atheme-contrast`);
  });
});

describe("custom CSS", () => {
  beforeAll(async () => {
    cookie ||= await signInAs("midnight-mango", "owner@midnightmango.test");
  });

  it("goes into the top layer of its own Site only, once the Theme is published", async () => {
    const marker = `--run-${Date.now().toString(36)}`;
    const css = `.c-rich-text { ${marker}: 1; }`;
    expect((await post(`${themePath}/css`, { customCss: css })).headers.location).toBe(`${themePath}?saved=1`);
    const screen = await send(adminHost, themePath, { cookie });
    const version = /name="version" value="(\d+)"/.exec(screen.body)![1];
    await post(`${themePath}/publish`, { version });

    const style = await siteCss(siteHost);
    expect(style.indexOf(marker)).toBeGreaterThan(style.indexOf("@layer custom {"));
    // Another Site does not get it.
    const other = `css-${Date.now().toString(36)}`;
    const artistPath = (await post("/midnight-mango/artists", { name: `CSS check ${other}` })).headers.location as string;
    await post(`${artistPath}/sites`, { name: `Other ${other}`, subdomain: other });
    const otherSite = await siteCss(`${other}.${platformDomain}`);
    await post(`${artistPath}/remove/confirm`);
    expect(otherSite).not.toContain(marker);
  });

  it("is refused with the line at fault, keeps the attempt, and never reaches the Site", async () => {
    const refused = await post(`${themePath}/css`, { customCss: ".a { color: red;\n.b {" });
    expect(refused.headers.location).toBe(`${themePath}?error=css-syntax&field=customCss&detail=2#custom-css`);

    const screen = await send(adminHost, `${themePath}?error=css-syntax&field=customCss&detail=2`, { cookie });
    expect(screen.body).toContain("near line 2");
    expect(screen.body).toContain(".b {");
    expect(await siteCss(siteHost)).not.toContain(".b {");
  });
});
