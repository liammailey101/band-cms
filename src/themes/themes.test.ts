import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { setStaffRoles } from "../admin/staff";
import { themeVersions } from "../db/schema";
import { loadPreviewByToken } from "../page-builder/page-builder";
import {
  createThemePreviewLink,
  loadSiteTheme,
  publishTheme,
  restoreThemeVersion,
  saveCustomCss,
  saveTheme,
  themeForDesign,
} from "./themes";
import { DEFAULT_TOKENS, tokensToForm, WIREFRAME_TOKENS, type ThemeTokens } from "./tokens";

const db = useTestDb({ beforeEach, afterAll });

function form(tokens: ThemeTokens) {
  const f = new FormData();
  for (const [k, v] of Object.entries(tokensToForm(tokens))) f.set(k, v);
  return f;
}

async function givenSite() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
  const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" });
  const other = await givenWorkspace(db, { slug: "other" });
  const outsider = await givenStaff(db, { workspaceId: other.id, email: "o@y.test", isOwner: true });
  return { designer, editor, outsider, site };
}

const green = { ...DEFAULT_TOKENS, primary: "#14532d" };

describe("Theme tokens", () => {
  it("start as the plain greyscale wireframe Theme, published as version 1 (ADR 0014)", async () => {
    const { designer, site } = await givenSite();

    expect((await loadSiteTheme(db, site.id)).tokens).toEqual(WIREFRAME_TOKENS);
    expect(await themeForDesign(db, designer, site.id)).toMatchObject({
      tokens: WIREFRAME_TOKENS,
      versions: [expect.objectContaining({ number: 1 })],
      publishedVersion: 1,
      hasUnpublished: false,
    });
  });

  it("are saved as a new version that only previews show until published", async () => {
    const { designer, site } = await givenSite();

    await saveTheme(db, designer, site.id, form(green));

    expect((await loadSiteTheme(db, site.id)).tokens).toEqual(WIREFRAME_TOKENS);
    expect((await loadSiteTheme(db, site.id, { preview: true })).tokens).toEqual(green);
    expect(await themeForDesign(db, designer, site.id)).toMatchObject({ tokens: green, hasUnpublished: true });

    await publishTheme(db, designer, site.id, "2");

    expect((await loadSiteTheme(db, site.id)).tokens).toEqual(green);
    expect(await themeForDesign(db, designer, site.id)).toMatchObject({ publishedVersion: 2, hasUnpublished: false });
  });

  it("keep every save as a version, and restoring one saves it again as the newest", async () => {
    const { designer, site } = await givenSite();
    await saveTheme(db, designer, site.id, form(green));
    await saveTheme(db, designer, site.id, form({ ...green, radius: 0 }));
    await saveTheme(db, designer, site.id, form({ ...green, radius: 0 })); // unchanged: no new version

    await restoreThemeVersion(db, designer, site.id, "2");

    const theme = await themeForDesign(db, designer, site.id);
    expect(theme.versions.map((v) => v.number)).toEqual([4, 3, 2, 1]);
    expect(theme.tokens).toEqual(green);
    await expect(restoreThemeVersion(db, designer, site.id, "9")).rejects.toMatchObject({ code: "theme-version-not-found" });
  });

  it("are not published if a colleague saved a newer version since the Designer looked", async () => {
    const { designer, site } = await givenSite();
    await saveTheme(db, designer, site.id, form(green));
    await saveTheme(db, designer, site.id, form({ ...green, radius: 0 }));

    await expect(publishTheme(db, designer, site.id, "2")).rejects.toMatchObject({ code: "theme-changed" });
    expect((await loadSiteTheme(db, site.id)).tokens).toEqual(WIREFRAME_TOKENS);
  });

  it("say when a save changed nothing", async () => {
    const { designer, site } = await givenSite();

    expect(await saveTheme(db, designer, site.id, form(green))).toBe(2);
    expect(await saveTheme(db, designer, site.id, form(green))).toBeNull();
  });

  it("refuse to restore a version that no longer passes, rather than saving the defaults", async () => {
    const { designer, site } = await givenSite();
    await saveTheme(db, designer, site.id, form(green));
    await db.update(themeVersions).set({ tokens: { ...green, headingFont: "a-font-since-removed" } });

    await expect(restoreThemeVersion(db, designer, site.id, "1")).rejects.toMatchObject({ code: "theme-version-unusable" });
  });

  it("refuse unreadable colours, naming the field", async () => {
    const { designer, site } = await givenSite();

    await expect(saveTheme(db, designer, site.id, form({ ...DEFAULT_TOKENS, text: "#eeeeee" }))).rejects.toMatchObject({
      code: "theme-contrast",
      field: "text",
    });
  });

  it("refuse a Theme naming every colour or size at fault", async () => {
    const { designer, site } = await givenSite();

    await expect(saveTheme(db, designer, site.id, form({ ...DEFAULT_TOKENS, text: "#eeeeee", link: "#f0f0f0" }))).rejects.toMatchObject({
      problems: [
        { field: "text", code: "theme-contrast" },
        { field: "link", code: "theme-contrast" },
      ],
    });
  });

  it("have nothing to publish without unpublished changes", async () => {
    const { designer, site } = await givenSite();

    await expect(publishTheme(db, designer, site.id, "")).rejects.toMatchObject({ code: "nothing-to-publish" });
  });

  it("can be changed only by a Designer of the Artist or an owner of its Workspace", async () => {
    const { editor, outsider, site } = await givenSite();

    await expect(saveTheme(db, editor, site.id, form(green))).rejects.toMatchObject({ code: "not-permitted" });
    await expect(themeForDesign(db, outsider, site.id)).rejects.toMatchObject({ code: "site-not-found" });
  });

  it("are shown with the home Page by a preview link", async () => {
    const { designer, site } = await givenSite();
    await saveTheme(db, designer, site.id, form(green));

    const { token, subdomain } = await createThemePreviewLink(db, designer, site.id);
    expect(subdomain).toBe("undertones");

    expect(await loadPreviewByToken(db, site.id, token)).toMatchObject({ page: { title: "Main" } });
  });

  it("fall back to the defaults when a stored version no longer passes", async () => {
    const { designer, site } = await givenSite();
    await saveTheme(db, designer, site.id, form(green));
    await db.update(themeVersions).set({ tokens: { headingFont: "a-font-since-removed" } });

    expect((await loadSiteTheme(db, site.id, { preview: true })).tokens).toEqual(DEFAULT_TOKENS);
  });
});

function cssForm(css: string) {
  const f = new FormData();
  f.set("customCss", css);
  return f;
}

describe("custom CSS", () => {
  const css = ".c-rich-text h1 { text-transform: uppercase; }";

  it("is saved as a Theme version that only previews show until the Theme is published", async () => {
    const { designer, site } = await givenSite();

    expect(await saveCustomCss(db, designer, site.id, cssForm(css))).toBe(2);

    expect(await loadSiteTheme(db, site.id)).toEqual({ tokens: WIREFRAME_TOKENS, customCss: "" });
    expect(await loadSiteTheme(db, site.id, { preview: true })).toEqual({ tokens: WIREFRAME_TOKENS, customCss: css });
    await publishTheme(db, designer, site.id, "2");
    expect((await loadSiteTheme(db, site.id)).customCss).toBe(css);
  });

  it("travels with the tokens: saving one keeps the other, and restoring brings both back", async () => {
    const { designer, site } = await givenSite();
    await saveCustomCss(db, designer, site.id, cssForm(css));
    await saveTheme(db, designer, site.id, form(green));
    expect(await loadSiteTheme(db, site.id, { preview: true })).toEqual({ tokens: green, customCss: css });

    await saveCustomCss(db, designer, site.id, cssForm(""));
    await restoreThemeVersion(db, designer, site.id, "3");

    expect(await loadSiteTheme(db, site.id, { preview: true })).toEqual({ tokens: green, customCss: css });
  });

  it("is refused when it cannot be read, keeping the attempt for its author only", async () => {
    const { designer, site } = await givenSite();
    const broken = ".a { color: red;\n.b {";

    await expect(saveCustomCss(db, designer, site.id, cssForm(broken))).rejects.toMatchObject({
      code: "css-syntax",
      field: "customCss",
      detail: "2",
    });

    expect((await loadSiteTheme(db, site.id, { preview: true })).customCss).toBe("");
    expect((await themeForDesign(db, designer, site.id)).failedCssAttempt).toBe(broken);
    await saveCustomCss(db, designer, site.id, cssForm(css));
    expect((await themeForDesign(db, designer, site.id)).failedCssAttempt).toBeNull();
  });

  it("stops offering a failed attempt once anyone saves a newer version, so it can't overwrite later work", async () => {
    const { designer, site } = await givenSite();
    await saveCustomCss(db, designer, site.id, cssForm(".a {")).catch(() => undefined);
    expect((await themeForDesign(db, designer, site.id)).failedCssAttempt).toBe(".a {");

    await saveTheme(db, designer, site.id, form(green));

    expect((await themeForDesign(db, designer, site.id)).failedCssAttempt).toBeNull();
  });

  it("is refused if it could break out of the page", async () => {
    const { designer, site } = await givenSite();

    await expect(saveCustomCss(db, designer, site.id, cssForm("</style><script>x()</script>"))).rejects.toMatchObject({
      code: "css-html",
    });
  });

  it("can be changed only by a Designer of the Artist or an owner", async () => {
    const { editor, site } = await givenSite();

    await expect(saveCustomCss(db, editor, site.id, cssForm(css))).rejects.toMatchObject({ code: "not-permitted" });
  });
});
