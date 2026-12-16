import type { Actor } from "../admin/permissions";
import type { Db } from "../db/client";
import { siteForDesign } from "../page-builder/page-builder";
import { checkDesign, type DesignCheckRun } from "./design-checks";
import { siteRefineSession } from "./design-sessions";

/**
 * The Design check run from the Look screen (#298), such as after a hand
 * edit to the CSS: every Page at desktop and phone width, in the Site's
 * refine session (which the check's preview links need).
 */
export async function checkLook(db: Db, actor: Actor, siteId: string, run: DesignCheckRun) {
  const site = await siteForDesign(db, actor, siteId);
  return checkDesign(db, site.id, await siteRefineSession(db, actor, site), run);
}

/** A preview of the Site's current look, Drafts and newest Theme version included, for the Look screen's pictures. */
export async function lookPreviewSession(db: Db, actor: Actor, siteId: string) {
  const site = await siteForDesign(db, actor, siteId);
  return { site, sessionId: await siteRefineSession(db, actor, site) };
}
