import { eq } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { pages } from "../db/schema";
import { editablePage } from "../page-builder/page-builder";
import { wireframeOf } from "../wireframes/page-layouts";
import type { DesignCheckRun } from "./design-checks";
import type { DesignModel } from "./design-model";
import { siteRefineSession } from "./design-sessions";
import { takeDesignStep } from "./design-steps";

/**
 * Match the look (#299): after Try another layout, one AI step restyles the
 * Page so it sits with the rest of the Site. It is an ordinary refining step
 * in the Site's own refine session, so it uses one step of the Site's
 * allowance and runs the Design check like any other. Returns the session
 * and the step, for the Refine with AI screen.
 */
export async function matchTheLook(db: Db, actor: Actor, pageId: string, model: DesignModel | null, options: { check?: DesignCheckRun; now?: Date } = {}) {
  const page = await editablePage(db, actor, pageId);
  const [row] = await db.select({ wireframe: pages.wireframe, layoutBefore: pages.layoutBefore }).from(pages).where(eq(pages.id, pageId));
  const wireframe = row ? wireframeOf(row) : null;
  // Only straight after Try another layout, which the button follows.
  if (!wireframe || !row.layoutBefore) throw new WorkspaceError("match-look-not-swapped");
  const sessionId = await siteRefineSession(db, actor, page.site);
  const suggestion =
    `The "${page.draft.title}" Page (${page.draft.path}) has just been switched to the "${wireframe.name}" layout: ${wireframe.description} ` +
    "Restyle what that Page needs so it matches the rest of the Site's look. Keep its Components and the other Pages as they are.";
  const step = await takeDesignStep(db, actor, page.site.id, sessionId, { suggestion, pictures: [] }, model, options);
  return { siteId: page.site.id, sessionId, step };
}
