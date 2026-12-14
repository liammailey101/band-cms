import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { designDirections, designSessions, type ContentType, type PageDraft, type Placement } from "../db/schema";
import { asPage, FRAME_PATH, placedComponents, siteDrafts } from "../page-builder/page-builder";
import { signValue, verifySignedValue } from "../security/secrets";
import type { PublishedPage } from "../sites/load-page";
import { withPlacedImages } from "./placed-images";
import { componentsOf, findBaseTemplate, type BaseTemplate, type TemplatePage } from "../templates/base-templates";
import { loadSiteTheme, type SiteTheme } from "../themes/themes";

/**
 * What a Design direction's private preview link shows on the Site's own
 * host: the direction's Base template (its home Page in its Site frame) with
 * the Theme the direction gives it. Lists show the Artist's live Content, and
 * Sample content where there is none yet. Nothing is saved to the Site; the
 * Site's own Pages and Theme are not used.
 *
 * Links are signed rather than stored, so the creator screen can show every
 * direction's preview without writing anything; each lasts a day.
 */

const PURPOSE = "design-preview";

/** Paths under this prefix show a Design session's design by private link. */
export const DESIGN_PREVIEW_PREFIX = "_design";
export const DESIGN_PREVIEW_LIFETIME_MS = 24 * 3600_000;

/** The template's own custom CSS, then the direction's: the custom CSS a direction gives a Site. */
export function designCustomCss(templateCss: string, designCss: string) {
  return designCss ? `${templateCss}\n\n${designCss}` : templateCss;
}

/** The secret part of a direction's preview address, good for a day from `now`. */
export function designPreviewToken(directionId: string, now: Date) {
  return signValue(PURPOSE, `${directionId}~${Math.floor((now.getTime() + DESIGN_PREVIEW_LIFETIME_MS) / 1000)}`);
}

/** What a design preview link shows: the Base template, with the Theme the direction gives it. */
export type DesignPreview = { directionId: string; template: BaseTemplate; theme: SiteTheme; placements: Placement[] };

/** The direction a preview link shows, if the link is genuine, unexpired and for this Site. */
export async function loadDesignPreview(db: Db, siteId: string, token: string, now: Date): Promise<DesignPreview | { refused: "unknown" | "expired" | "other-site" }> {
  const signed = verifySignedValue(PURPOSE, token);
  const [directionId, expires] = signed?.split("~") ?? [];
  if (!directionId || !/^\d+$/.test(expires ?? "") || !/^[0-9a-f-]{36}$/.test(directionId)) return { refused: "unknown" };
  const [found] = await db
    .select({ siteId: designSessions.siteId, templateId: designDirections.templateId, css: designDirections.css, placements: designDirections.placements })
    .from(designDirections)
    .innerJoin(designSessions, eq(designDirections.sessionId, designSessions.id))
    .where(eq(designDirections.id, directionId));
  const template = found ? findBaseTemplate(found.templateId) : null;
  if (!found || !template) return { refused: "unknown" };
  if (found.siteId !== siteId) return { refused: "other-site" };
  if (Number(expires) * 1000 <= now.getTime()) return { refused: "expired" };
  return {
    directionId,
    template,
    placements: found.placements,
    // Theme tokens stay at the template's; the whole look is in the CSS (ADR 0011).
    theme: { tokens: template.theme.tokens, customCss: designCustomCss(template.theme.customCss, found.css) },
  };
}

/** A template Page as a live Page holds it, with these media placed in its picture settings, for showing without saving. */
export function templatePage(page: TemplatePage, title = page.title, placed: string[] = []): PublishedPage {
  return { title, components: placedComponents({ path: page.path, title, seoTitle: null, seoDescription: null, components: withPlacedImages(componentsOf(page.components), placed) }) };
}

/** The URL patterns the template's Detail layouts give its items, for links in the preview's lists. */
export function templateDetailLayouts(template: BaseTemplate) {
  return (Object.entries(template.detailLayouts) as [ContentType, TemplatePage][]).map(([detailOf, layout]) => ({ pattern: layout.path, detailOf, detailTag: null }));
}

const DRAFTS_PURPOSE = "design-drafts";

/** The secret part of the address that previews a built session's Site as its Drafts hold it, good for a day from `now`. */
export function designDraftsToken(sessionId: string, now: Date) {
  return signValue(DRAFTS_PURPOSE, `${sessionId}~${Math.floor((now.getTime() + DESIGN_PREVIEW_LIFETIME_MS) / 1000)}`);
}

/** What a drafts preview link shows: a Page and the Site frame as their Drafts hold them, in the newest Theme version. */
export type DesignDraftsPreview = { sessionId: string; page: PublishedPage; frame: PublishedPage; theme: SiteTheme };

/** Under a drafts preview's address, the Page at `<path>` shows at `path/<path>` (the home Page at the address itself). */
export const DRAFTS_PAGE_SEGMENT = "path";

/** Where a drafts preview shows the Page at `path`, on the Site at `siteOrigin`. */
export function designDraftsAddress(siteOrigin: string, token: string, path: string) {
  const base = new URL(`/${DESIGN_PREVIEW_PREFIX}/${token}`, siteOrigin).href;
  return path === "/" ? base : `${base}/${DRAFTS_PAGE_SEGMENT}${path}`;
}

/** A Draft as the Site shows it, each Component keeping its Draft id, so the aiming preview can say which was clicked (#212). */
function withDraftIds(draft: PageDraft): PublishedPage {
  const page = asPage(draft);
  return { ...page, components: page.components.map((component, i) => ({ ...component, id: draft.components[i].id })) };
}

/**
 * The Site as its Drafts hold it now, for the refining screen's live preview
 * (#211) and the accessibility check after each step (#213), if the link is
 * genuine, unexpired and for a session of this Site. Pages without a Draft
 * show as they are live; a path with no Page (or a Detail layout's) is unknown.
 */
export async function loadDesignDrafts(db: Db, siteId: string, token: string, now: Date, path = "/"): Promise<DesignDraftsPreview | { refused: "unknown" | "expired" | "other-site" }> {
  const signed = verifySignedValue(DRAFTS_PURPOSE, token);
  const [sessionId, expires] = signed?.split("~") ?? [];
  if (!sessionId || !/^\d+$/.test(expires ?? "") || !/^[0-9a-f-]{36}$/.test(sessionId)) return { refused: "unknown" };
  const [found] = await db.select({ siteId: designSessions.siteId }).from(designSessions).where(eq(designSessions.id, sessionId));
  if (!found) return { refused: "unknown" };
  if (found.siteId !== siteId) return { refused: "other-site" };
  if (Number(expires) * 1000 <= now.getTime()) return { refused: "expired" };
  const drafts = await siteDrafts(db, siteId);
  const page = drafts.find((p) => p.path === path && p.path !== FRAME_PATH && !p.path.includes("{"));
  const frame = drafts.find((p) => p.path === FRAME_PATH);
  const empty = (title: string): PublishedPage => ({ title, components: [] });
  if (!page && path !== "/") return { refused: "unknown" };
  return {
    sessionId,
    page: page ? withDraftIds(page.draft) : empty("Home"),
    frame: frame ? withDraftIds(frame.draft) : empty("Site frame"),
    theme: await loadSiteTheme(db, siteId, { preview: true }),
  };
}
