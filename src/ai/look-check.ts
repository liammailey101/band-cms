import { and, eq } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import type { Db } from "../db/client";
import { designSessions } from "../db/schema";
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

/** Set up the Look screen's preview: the Site's refine session, whose signed links show the Drafts and newest version. */
export async function startLookPreview(db: Db, actor: Actor, siteId: string) {
  const site = await siteForDesign(db, actor, siteId);
  return siteRefineSession(db, actor, site);
}

/** The session the Look screen's preview is drawn from, if it has been set up; read only, for a GET. */
export async function lookPreviewSessionId(db: Db, siteId: string) {
  const [row] = await db
    .select({ id: designSessions.id })
    .from(designSessions)
    .where(and(eq(designSessions.siteId, siteId), eq(designSessions.refinesSite, true)))
    .limit(1);
  return row?.id ?? null;
}
