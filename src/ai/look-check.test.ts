import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { themeForDesign, publishTheme, saveCustomCss } from "../themes/themes";
import { DEFAULT_WIREFRAMES } from "../wireframes/wireframes";
import { currentDesignCheck, requireCheckAfterHandEdit, siteDesignCheck } from "./design-check-gate";
import { checkLook, lookPreviewSessionId, startLookPreview } from "./look-check";
import type { PageChecker, PageToCheck } from "./page-checks";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-16T10:00:00Z");

async function given() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" }, { wireframes: DEFAULT_WIREFRAMES });
  return { owner, site };
}

const form = (css: string) => {
  const data = new FormData();
  data.set("customCss", css);
  return data;
};

async function newestVersion(actor: Awaited<ReturnType<typeof given>>["owner"], siteId: string) {
  return String((await themeForDesign(db, actor, siteId)).versions[0].number);
}

describe("a hand edit to the CSS on the Look screen (#298)", () => {
  it("can't be published until the accessibility check has run on it", async () => {
    const { owner, site } = await given();
    await saveCustomCss(db, owner, site.id, form("body { color: #111; }"));
    await requireCheckAfterHandEdit(db, site.id, now);
    expect(await siteDesignCheck(db, site.id)).toMatchObject({ state: "unchecked" });
    await expect(publishTheme(db, owner, site.id, await newestVersion(owner, site.id))).rejects.toMatchObject({ code: "design-check-not-run" });

    const calls: PageToCheck[][] = [];
    const checker: PageChecker = { check: async (pages) => (calls.push(pages), { ok: true, failures: [] }) };
    expect(await checkLook(db, owner, site.id, { checker, siteOrigin: () => "http://undertones.bandcms.test", now })).toMatchObject({ state: "passed" });
    expect(calls[0].map((p) => p.path)).toContain("/");
    await publishTheme(db, owner, site.id, await newestVersion(owner, site.id));
  });

  it("leaves an earlier check alone: CSS changed since already needs another", async () => {
    const { owner, site } = await given();
    const checker: PageChecker = { check: async () => ({ ok: true, failures: [] }) };
    await checkLook(db, owner, site.id, { checker, siteOrigin: () => "http://undertones.bandcms.test", now });
    await saveCustomCss(db, owner, site.id, form("body { color: #222; }"));
    await requireCheckAfterHandEdit(db, site.id, now);
    expect(await siteDesignCheck(db, site.id)).toMatchObject({ state: "passed" });
    // Shown as it stands for the CSS now, as publishing treats it.
    expect(await currentDesignCheck(db, site.id)).toMatchObject({ state: "unchecked" });
    await expect(publishTheme(db, owner, site.id, await newestVersion(owner, site.id))).rejects.toMatchObject({ code: "design-check-not-run" });
  });
});

describe("the Look screen's preview", () => {
  it("is set up by a press, never by opening the screen, and once per Site", async () => {
    const { owner, site } = await given();
    expect(await lookPreviewSessionId(db, site.id)).toBeNull();
    const id = await startLookPreview(db, owner, site.id);
    expect(await startLookPreview(db, owner, site.id)).toBe(id);
    expect(await lookPreviewSessionId(db, site.id)).toBe(id);
  });
});
