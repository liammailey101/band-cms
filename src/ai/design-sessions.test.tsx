import { renderToStaticMarkup } from "react-dom/server";
import { eq } from "drizzle-orm";
import { afterAll, afterEach, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite, setContributorSettings } from "../admin/artists";
import { setStaffRoles } from "../admin/staff";
import { WorkspaceError } from "../admin/workspace-error";
import type { ComponentContext } from "../components/definition";
import { loadPageData } from "../components/page-data";
import { PageView } from "../components/page-view";
import { designSessions } from "../db/schema";
import { loggablePath, setLogSink } from "../observability/log";
import { resolveSitePath } from "../sites/resolve-path";
import { BASE_TEMPLATES, findBaseTemplate } from "../templates/base-templates";
import { loadSiteTheme } from "../themes/themes";
import { loadDesignPreview } from "./design-preview";
import { createDesignPreviewLink, designSessionsFor, startDesignSession } from "./design-sessions";
import { RECORDED_FIRST_DESIGNS } from "./recorded-designs";
import { standInDesignModel } from "./stand-in-design-model";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-14T12:00:00Z");

async function givenSite() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const contributor = await givenStaff(db, { workspaceId: workspace.id, email: "band@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
  await setContributorSettings(db, workspace.id, artist.id, { enabled: true, approval: false });
  await setStaffRoles(db, workspace.id, contributor.id, { [artist.id]: "contributor" });
  const site = { ...(await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" })), artistId: artist.id };
  const other = { ...(await createSite(db, workspace.id, artist.id, { name: "Tour", subdomain: "undertones-tour" })), artistId: artist.id };
  return { owner, designer, editor, contributor, site, other };
}

const punk = RECORDED_FIRST_DESIGNS[0].design;

async function sessionRow(id: string) {
  const [row] = await db.select().from(designSessions).where(eq(designSessions.id, id));
  return row;
}

const logged: Record<string, unknown>[] = [];
beforeEach(() => {
  logged.length = 0;
  setLogSink((line) => logged.push(JSON.parse(line)));
});
afterEach(() => setLogSink(null));

describe("first design from a text brief", () => {
  it("stores the brief and the design the model answered with, without changing the Site", async () => {
    const { designer, site } = await givenSite();
    const model = standInDesignModel();

    const id = await startDesignSession(db, designer, site.id, { brief: "  A loud punk band from Derry, black and white.  " }, model);

    expect(await sessionRow(id)).toMatchObject({
      siteId: site.id,
      createdBy: designer.id,
      brief: "A loud punk band from Derry, black and white.",
      design: { templateId: "photo-hero", css: punk.css, summary: punk.summary },
      failure: null,
    });
    // Nothing live, nothing even unpublished: the Site's own Theme is untouched.
    expect(await loadSiteTheme(db, site.id, { preview: true })).toEqual(await loadSiteTheme(db, site.id));
    const sessions = (await designSessionsFor(db, designer, site.id)).sessions;
    expect(sessions).toMatchObject([{ id, templateName: "Photo hero", failure: null }]);
  });

  it("asks the model with the brief, the Base templates, the published class names and the library fonts", async () => {
    const { owner, site } = await givenSite();
    const model = standInDesignModel([punk]);

    await startDesignSession(db, owner, site.id, { brief: "Folk, warm and wooden." }, model);

    const [request] = model.requests;
    expect(request).toMatchObject({ artistName: "The Undertones", siteName: "Main", brief: "Folk, warm and wooden." });
    expect(request.templates.map((t) => t.id)).toEqual(BASE_TEMPLATES.map((t) => t.id));
    expect(request.classNames).toContain(".c-header: ");
    expect(request.classNames).toContain('[data-page="/tour-dates/reviews"]');
    expect(request.fonts).toContain("Abril Fatface");
    expect(request.fonts).not.toContain("Arial (on every device)");
  });

  it("logs each model call's tokens, model and cost estimate under the Design session", async () => {
    const { designer, site } = await givenSite();

    const id = await startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel());

    expect(logged.filter((l) => l.event === "design.model_called")).toEqual([
      expect.objectContaining({ designSessionId: id, model: "stand-in", outcome: "answered", usedInput: 4, usedOutput: punk.css.length, costEstimateUsd: 0 }),
    ]);
  });

  it("sends an answer that fails the CSS checks back once with what was wrong", async () => {
    const { designer, site } = await givenSite();
    const model = standInDesignModel([{ ...punk, css: "@import 'https://evil.example/x.css';" }, punk]);

    const id = await startDesignSession(db, designer, site.id, { brief: "punk" }, model);

    expect(model.requests).toHaveLength(2);
    expect(model.requests[1].retry).toEqual({ answer: expect.objectContaining({ css: "@import 'https://evil.example/x.css';" }), problem: expect.stringContaining("@import") });
    expect((await sessionRow(id)).design).toMatchObject({ css: punk.css });
  });

  it("gives up after the second unusable answer, and when the model declines or fails", async () => {
    const { designer, site } = await givenSite();

    const unknownTemplate = await startDesignSession(db, designer, site.id, { brief: "x" }, standInDesignModel([{ ...punk, templateId: "glitter" }]));
    const refused = await startDesignSession(db, designer, site.id, { brief: "x" }, standInDesignModel([{ refused: true }]));
    const failed = await startDesignSession(db, designer, site.id, { brief: "x" }, standInDesignModel([{ failed: true }]));

    expect(await sessionRow(unknownTemplate)).toMatchObject({ design: null, failure: "failed" });
    expect(await sessionRow(refused)).toMatchObject({ design: null, failure: "refused" });
    expect(await sessionRow(failed)).toMatchObject({ design: null, failure: "failed" });
  });

  it("says AI is not set up, and asks for a brief, before sending anything", async () => {
    const { designer, site } = await givenSite();
    const model = standInDesignModel();

    await expect(startDesignSession(db, designer, site.id, { brief: "punk" }, null)).rejects.toMatchObject({ code: "ai-not-set-up" });
    await expect(startDesignSession(db, designer, site.id, { brief: "   " }, model)).rejects.toMatchObject({ code: "brief-missing", field: "brief" });
    await expect(startDesignSession(db, designer, site.id, { brief: "x".repeat(4001) }, model)).rejects.toMatchObject({ code: "brief-too-long" });
    expect(model.requests).toEqual([]);
    expect(await db.select().from(designSessions)).toEqual([]);
  });

  it("caps a Site at 5 briefs a day", async () => {
    const { designer, site, other } = await givenSite();
    for (let i = 0; i < 5; i++) await startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel());

    await expect(startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel())).rejects.toMatchObject({ code: "design-briefs-used-up" });
    await db.update(designSessions).set({ createdAt: new Date(Date.now() - 25 * 3600_000) });
    await startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel());
    expect(await designSessionsFor(db, designer, other.id)).toMatchObject({ sessions: [] });
  });

  it("marks the session failed when asking the model throws", async () => {
    const { designer, site } = await givenSite();
    const broken = { name: "broken", firstDesign: async () => Promise.reject(new Error("boom")) };

    await expect(startDesignSession(db, designer, site.id, { brief: "punk" }, broken)).rejects.toThrow("boom");
    expect((await designSessionsFor(db, designer, site.id)).sessions).toMatchObject([{ design: null, failure: "failed" }]);
  });

  it("is only for owners and the Artist's Designers", async () => {
    const { editor, contributor, site } = await givenSite();
    const outsiderWorkspace = await givenWorkspace(db, { slug: "other" });
    const outsider = await givenStaff(db, { workspaceId: outsiderWorkspace.id, email: "o@y.test", isOwner: true });

    for (const actor of [editor, contributor, outsider]) {
      await expect(startDesignSession(db, actor, site.id, { brief: "punk" }, standInDesignModel())).rejects.toBeInstanceOf(WorkspaceError);
      await expect(designSessionsFor(db, actor, site.id)).rejects.toBeInstanceOf(WorkspaceError);
    }
  });
});

describe("design preview", () => {
  async function givenDesign() {
    const given = await givenSite();
    const id = await startDesignSession(db, given.designer, given.site.id, { brief: "punk" }, standInDesignModel());
    return { ...given, id };
  }

  it("shows the design's template with the template's tokens and its CSS after the template's own, by private link", async () => {
    const { designer, site, id } = await givenDesign();
    const { token, subdomain } = await createDesignPreviewLink(db, designer, site.id, id, { now });
    const template = findBaseTemplate("photo-hero")!;

    expect(subdomain).toBe("undertones");
    const preview = await loadDesignPreview(db, site.id, token, now);
    expect(preview).toMatchObject({ designSessionId: id, template: { id: "photo-hero" } });
    expect("theme" in preview && preview.theme).toEqual({ tokens: template.theme.tokens, customCss: `${template.theme.customCss}\n\n${punk.css}` });
  });

  it("is refused on another Site, once expired, and after a new link replaces it", async () => {
    const { designer, site, other, id } = await givenDesign();
    const { token } = await createDesignPreviewLink(db, designer, site.id, id, { now });

    expect(await loadDesignPreview(db, other.id, token, now)).toEqual({ refused: "other-site" });
    expect(await loadDesignPreview(db, site.id, token, new Date(now.getTime() + 8 * 24 * 3600_000))).toEqual({ refused: "expired" });
    await createDesignPreviewLink(db, designer, site.id, id, { now });
    expect(await loadDesignPreview(db, site.id, token, now)).toEqual({ refused: "unknown" });
    await expect(createDesignPreviewLink(db, designer, other.id, id)).rejects.toMatchObject({ code: "design-not-found" });
    await expect(createDesignPreviewLink(db, designer, site.id, "not-a-uuid")).rejects.toMatchObject({ code: "design-not-found" });
  });

  it("has no link for a session with no design", async () => {
    const { designer, site } = await givenSite();
    const id = await startDesignSession(db, designer, site.id, { brief: "x" }, standInDesignModel([{ refused: true }]));

    await expect(createDesignPreviewLink(db, designer, site.id, id)).rejects.toMatchObject({ code: "design-not-found" });
  });

  it("serves the template's home Page in its Site frame, with Sample content and the design's Theme, at /_design/<token>", async () => {
    const { designer, site, id } = await givenDesign();
    const { token } = await createDesignPreviewLink(db, designer, site.id, id, { now });

    const resolved = await resolveSitePath(db, site, ["_design", token], now);
    if ("refused" in resolved || "redirect" in resolved) throw new Error("not served");
    expect(resolved).toMatchObject({ isPreview: true, basePath: `/_design/${token}`, served: { kind: "design-preview", designSessionId: id } });
    expect(resolved.theme?.customCss).toContain(punk.css);
    expect(resolved.detailPatterns).toMatchObject({ news: "/news/{slug}" });
    const types = resolved.page.components.map((c) => c.type);
    expect(types).toEqual(expect.arrayContaining(["header", "artist-hero", "release-latest", "footer"]));

    const context: ComponentContext = {
      db,
      artistId: site.artistId,
      siteId: site.id,
      now,
      isPreview: true,
      query: new URLSearchParams(),
      basePath: resolved.basePath,
      pageNumber: 1,
      detail: null,
      detailPatterns: resolved.detailPatterns,
      taggedDetailPatterns: resolved.taggedDetailPatterns,
      shown: { address: "/", title: resolved.page.title },
    };
    const html = renderToStaticMarkup(<PageView page={resolved.page} data={await loadPageData(resolved.page, context)} hooks={resolved.hooks} />);
    expect(html).toContain("Sample release");
    expect(await resolveSitePath(db, site, ["_design", "nope"], now)).toEqual({ refused: "preview", reason: "unknown" });
  });

  it("keeps the link's token out of the logs", () => {
    expect(loggablePath("/_design/abc123?x=1")).toBe("/_design/[redacted]");
    expect(loggablePath("/_design/abc123/page/2")).toBe("/_design/[redacted]/page/2");
  });
});
