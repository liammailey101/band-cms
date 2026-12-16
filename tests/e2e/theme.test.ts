import { beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** The Look screen (#298, the Theme screen before): a Site's look is CSS, edited by hand behind Advanced, checked, then published. */
const siteHost = `undertones.${platformDomain}`;
let cookie = "";
let lookPath = "";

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
    lookPath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36}\/look)"/.exec(home.body)![1];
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

  it("marks every Page with its address and section for custom CSS, and lists those hooks with the CSS", async () => {
    expect((await get(siteHost, "/")).body).toContain('<div class="bc-page" data-page="/" data-section="">');
    const screen = (await send(adminHost, `${lookPath}/css`, { cookie })).body;
    expect(screen).toContain("[data-section=&quot;tour-dates&quot;]");
    expect(screen).toContain("[data-item=&quot;news&quot;]");
  });

  it("shows the look with no colour or font pickers, and sends the old Theme screen there", async () => {
    const screen = (await send(adminHost, lookPath, { cookie })).body;
    expect(screen).toContain("How it looks now");
    expect(screen).toContain("Refine with AI");
    expect(screen).toContain("Edit the CSS by hand");
    expect(screen).not.toContain('type="color"');
    expect(screen).not.toContain("Heading letters");
    const old = await send(adminHost, lookPath.replace(/\/look$/, "/theme"), { cookie });
    expect(old.status).toBe(308);
    expect(String(old.headers.location)).toContain("/look");
  });
});

describe("custom CSS", () => {
  beforeAll(async () => {
    cookie ||= await signInAs("midnight-mango", "owner@midnightmango.test");
  });

  it("goes into the top layer of its own Site only, once checked and published", async () => {
    const marker = `--run-${Date.now().toString(36)}`;
    const css = `.c-rich-text { ${marker}: 1; }`;
    expect((await post(`${lookPath}/css/save`, { customCss: css })).headers.location).toBe(`${lookPath}?saved=1`);
    const screen = await send(adminHost, lookPath, { cookie });
    const version = /name="version" value="(\d+)"/.exec(screen.body)![1];
    // A hand edit waits for the accessibility check.
    expect(String((await post(`${lookPath}/publish`, { version })).headers.location)).toContain("error=design-check-not-run");
    expect((await post(`${lookPath}/check`)).headers.location).toBe(`${lookPath}?checked=passed#design-check`);
    expect((await post(`${lookPath}/publish`, { version })).headers.location).toBe(`${lookPath}?published=1`);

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
    const refused = await post(`${lookPath}/css/save`, { customCss: ".a { color: red;\n.b {" });
    expect(refused.headers.location).toBe(`${lookPath}/css?error=css-syntax&field=customCss&detail=2`);

    const screen = await send(adminHost, `${lookPath}/css?error=css-syntax&field=customCss&detail=2`, { cookie });
    expect(screen.body).toContain("near line 2");
    expect(screen.body).toContain(".b {");
    expect(await siteCss(siteHost)).not.toContain(".b {");
  });
});
