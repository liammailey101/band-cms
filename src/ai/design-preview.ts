import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { designSessions, type ContentType } from "../db/schema";
import { placedComponents } from "../page-builder/page-builder";
import { hashToken } from "../security/tokens";
import type { PublishedPage } from "../sites/load-page";
import { componentsOf, findBaseTemplate, type BaseTemplate, type TemplatePage } from "../templates/base-templates";
import type { SiteTheme } from "../themes/themes";

/**
 * What a Design session's private preview link shows on the Site's own
 * host: the design's Base template (its home Page in its Site frame) with
 * the Theme the design gives it: lists show the Artist's live Content, and
 * Sample content where there is none yet. Nothing
 * is saved to the Site; the Site's own Pages and Theme are not used.
 */

/** The template's own custom CSS, then the design's: the custom CSS the design gives a Site. */
export function designCustomCss(templateCss: string, designCss: string) {
  return designCss ? `${templateCss}\n\n${designCss}` : templateCss;
}

/** What a design preview link shows: the Base template, with the Theme the design gives it. */
export type DesignPreview = { designSessionId: string; template: BaseTemplate; theme: SiteTheme };

/** The design a preview link shows, if the token is live and belongs to this Site. */
export async function loadDesignPreview(db: Db, siteId: string, token: string, now: Date): Promise<DesignPreview | { refused: "unknown" | "expired" | "other-site" }> {
  if (!token) return { refused: "unknown" };
  const [found] = await db
    .select({ id: designSessions.id, siteId: designSessions.siteId, design: designSessions.design, expiresAt: designSessions.previewExpiresAt })
    .from(designSessions)
    .where(eq(designSessions.previewTokenHash, hashToken(token)));
  const template = found?.design ? findBaseTemplate(found.design.templateId) : null;
  if (!found || !found.design || !template) return { refused: "unknown" };
  if (found.siteId !== siteId) return { refused: "other-site" };
  if (!found.expiresAt || found.expiresAt <= now) return { refused: "expired" };
  return {
    designSessionId: found.id,
    template,
    // Theme tokens stay at the template's; the whole look is in the CSS (ADR 0011).
    theme: { tokens: template.theme.tokens, customCss: designCustomCss(template.theme.customCss, found.design.css) },
  };
}

/** A template Page as a live Page holds it, for showing without saving. */
export function templatePage(page: TemplatePage, title = page.title): PublishedPage {
  return { title, components: placedComponents({ path: page.path, title, seoTitle: null, seoDescription: null, components: componentsOf(page.components) }) };
}

/** The URL patterns the template's Detail layouts give its items, for links in the preview's lists. */
export function templateDetailLayouts(template: BaseTemplate) {
  return (Object.entries(template.detailLayouts) as [ContentType, TemplatePage][]).map(([detailOf, layout]) => ({ pattern: layout.path, detailOf, detailTag: null }));
}
