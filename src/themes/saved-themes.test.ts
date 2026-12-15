import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { setStaffRoles } from "../admin/staff";
import { setLogSink } from "../observability/log";
import { applySavedTheme, deleteSavedTheme, saveThemeToWorkspace, savedThemesFor } from "./saved-themes";
import { loadSiteTheme, publishTheme, saveCustomCss, saveTheme, themeForDesign } from "./themes";
import { DEFAULT_TOKENS, tokensToForm, WIREFRAME_TOKENS, type ThemeTokens } from "./tokens";

const db = useTestDb({ beforeEach, afterAll });

function tokensForm(tokens: ThemeTokens) {
  const f = new FormData();
  for (const [k, v] of Object.entries(tokensToForm(tokens))) f.set(k, v);
  return f;
}

function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
}

async function given() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test", name: "Dee Signer" });
  const other = await givenStaff(db, { workspaceId: workspace.id, email: "other@x.test" });
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const undertones = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const rudi = await givenArtist(db, { workspaceId: workspace.id, name: "Rudi" });
  await setStaffRoles(db, workspace.id, designer.id, { [undertones.id]: "designer", [rudi.id]: "designer" });
  await setStaffRoles(db, workspace.id, other.id, { [undertones.id]: "designer", [rudi.id]: "designer" });
  await setStaffRoles(db, workspace.id, editor.id, { [undertones.id]: "editor" });
  const main = await createSite(db, workspace.id, undertones.id, { name: "Main", subdomain: "undertones" });
  const second = await createSite(db, workspace.id, rudi.id, { name: "Rudi", subdomain: "rudi" });
  const elsewhere = await givenWorkspace(db, { slug: "elsewhere" });
  const outsider = await givenStaff(db, { workspaceId: elsewhere.id, email: "o@y.test", isOwner: true });
  return { owner, designer, other, editor, outsider, main, second };
}

const green = { ...DEFAULT_TOKENS, primary: "#14532d" };

describe("Saved themes", () => {
  it("saves a Site's Theme, tokens and custom CSS as last saved, to the Workspace under a name", async () => {
    const { designer, main, second } = await given();
    await saveTheme(db, designer, main.id, tokensForm(green));
    await saveCustomCss(db, designer, main.id, form({ customCss: ".c-hero { padding: 2rem; }" }));
    const logs: string[] = [];
    setLogSink((line) => logs.push(line));
    try {
      await saveThemeToWorkspace(db, designer, main.id, form({ name: "  Green stage " }));
    } finally {
      setLogSink(null);
    }
    // Listed from any Site in the Workspace, with who saved it.
    const listed = (await savedThemesFor(db, designer, second.id)).items;
    expect(listed).toMatchObject([{ name: "Green stage", savedBy: "Dee Signer", canChange: true }]);
    expect(logs.join("\n")).toContain("saved_theme.saved");
  });

  it("refuses a missing or taken name unless asked to replace it", async () => {
    const { designer, main } = await given();
    await expect(saveThemeToWorkspace(db, designer, main.id, form({ name: " " }))).rejects.toMatchObject({ code: "saved-theme-name-missing", field: "name" });
    await expect(saveThemeToWorkspace(db, designer, main.id, form({ name: "x".repeat(81) }))).rejects.toMatchObject({ code: "saved-theme-name-missing", field: "name" });
    await saveThemeToWorkspace(db, designer, main.id, form({ name: "Green stage" }));
    await expect(saveThemeToWorkspace(db, designer, main.id, form({ name: "green STAGE" }))).rejects.toMatchObject({ code: "saved-theme-name-taken", field: "name" });
    await saveTheme(db, designer, main.id, tokensForm(green));
    expect(await saveThemeToWorkspace(db, designer, main.id, form({ name: "Green stage", replace: "on" }))).toMatchObject({ replaced: true });
    expect((await savedThemesFor(db, designer, main.id)).items).toHaveLength(1);
  });

  it("applies to another Site as a copy: a new unpublished Theme version, untouched by later changes to the Saved theme", async () => {
    const { designer, main, second } = await given();
    await saveTheme(db, designer, main.id, tokensForm(green));
    await saveCustomCss(db, designer, main.id, form({ customCss: ".c-hero { padding: 2rem; }" }));
    const { id } = await saveThemeToWorkspace(db, designer, main.id, form({ name: "Green stage" }));

    expect(await applySavedTheme(db, designer, second.id, id)).toBe(2);
    expect(await loadSiteTheme(db, second.id, { preview: true })).toEqual({ tokens: green, customCss: ".c-hero { padding: 2rem; }" });
    expect((await loadSiteTheme(db, second.id)).tokens).toEqual(WIREFRAME_TOKENS); // not live until published
    expect(await applySavedTheme(db, designer, second.id, id)).toBeNull(); // already the same: no new version
    await publishTheme(db, designer, second.id, "2");

    // Changing the Saved theme leaves the Site that used it as it was.
    await saveTheme(db, designer, main.id, tokensForm({ ...green, radius: 0 }));
    await saveThemeToWorkspace(db, designer, main.id, form({ name: "Green stage", replace: "on" }));
    expect((await themeForDesign(db, designer, second.id)).tokens).toEqual(green);
    expect((await loadSiteTheme(db, second.id)).tokens).toEqual(green);
    // The Saved theme itself did change: a Site starting from it now gets the new version.
    expect(await applySavedTheme(db, designer, second.id, id)).toBe(3);
    expect((await loadSiteTheme(db, second.id, { preview: true })).tokens).toEqual({ ...green, radius: 0 });
  });

  it("is for those who design the Site, and never crosses Workspaces", async () => {
    const { designer, editor, outsider, main } = await given();
    const { id } = await saveThemeToWorkspace(db, designer, main.id, form({ name: "Green stage" }));
    await expect(saveThemeToWorkspace(db, editor, main.id, form({ name: "Mine" }))).rejects.toMatchObject({ code: "not-permitted" });
    await expect(applySavedTheme(db, editor, main.id, id)).rejects.toMatchObject({ code: "not-permitted" });
    await expect(savedThemesFor(db, outsider, main.id)).rejects.toMatchObject({ code: "site-not-found" });
    await expect(applySavedTheme(db, designer, main.id, "00000000-0000-4000-8000-000000000000")).rejects.toMatchObject({ code: "saved-theme-not-found" });
    await expect(applySavedTheme(db, designer, main.id, "nope")).rejects.toMatchObject({ code: "saved-theme-not-found" });
  });

  it("can be deleted by whoever saved it or a Workspace owner; Sites that used it keep their Theme", async () => {
    const { owner, designer, other, main, second } = await given();
    await saveTheme(db, designer, main.id, tokensForm(green));
    const { id } = await saveThemeToWorkspace(db, designer, main.id, form({ name: "Green stage" }));
    await applySavedTheme(db, designer, second.id, id);
    expect((await savedThemesFor(db, other, main.id)).items[0].canChange).toBe(false);
    await expect(deleteSavedTheme(db, other, main.id, id)).rejects.toMatchObject({ code: "saved-theme-not-yours" });
    await expect(saveThemeToWorkspace(db, other, main.id, form({ name: "Green stage", replace: "on" }))).rejects.toMatchObject({ code: "saved-theme-not-yours" });
    await deleteSavedTheme(db, designer, main.id, id);
    expect((await savedThemesFor(db, owner, main.id)).items).toEqual([]);
    expect((await loadSiteTheme(db, second.id, { preview: true })).tokens).toEqual(green);

    const again = await saveThemeToWorkspace(db, designer, main.id, form({ name: "Again" }));
    await deleteSavedTheme(db, owner, main.id, again.id);
    await expect(deleteSavedTheme(db, owner, main.id, again.id)).rejects.toMatchObject({ code: "saved-theme-not-found" });
  });
});
