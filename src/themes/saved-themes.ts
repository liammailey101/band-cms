import { and, asc, eq, sql } from "drizzle-orm";
import { countRows, fetchPage, limited, type PageRequest, type Paged } from "@/db/paging";
import type { Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { savedThemes, sites, staff } from "../db/schema";
import { log } from "../observability/log";
import { siteForDesign } from "../page-builder/page-builder";
import { checkCustomCss } from "./custom-css";
import { addThemeVersion, loadSiteTheme } from "./themes";
import { parseTokens } from "./tokens";

/**
 * Saved themes (CONTEXT.md): a Workspace keeps a Site's Theme under a name
 * and starts other Sites' Themes from it. Applying copies it into the Site's
 * own Theme versions, unpublished, so changing or deleting a Saved theme
 * never alters a Site. Reached from a Site's Look screen (as Saved looks, #298), so every function
 * checks the caller may design that Site; replacing or deleting one is for
 * whoever saved it and Workspace owners.
 */

export const SAVED_THEME_NAME_MAX = 80;

export type SavedThemeSummary = { id: string; name: string; savedBy: string | null; savedFrom: string | null; updatedAt: Date; canChange: boolean };

const mayChange = (actor: Actor, savedBy: string | null) => actor.isOwner || savedBy === actor.id;

/** The Workspace's Saved themes, by name, for a Site's Look screen. */
export async function savedThemesFor(db: Db, actor: Actor, siteId: string, page?: PageRequest): Promise<Paged<SavedThemeSummary>> {
  await siteForDesign(db, actor, siteId);
  const where = eq(savedThemes.workspaceId, actor.workspaceId);
  return fetchPage(page, () => countRows(db, savedThemes, where), async (limit, offset) => {
    const rows = await limited(
      db
        .select({ id: savedThemes.id, name: savedThemes.name, savedById: savedThemes.savedBy, savedBy: staff.name, savedFrom: sites.name, updatedAt: savedThemes.updatedAt })
        .from(savedThemes)
        .leftJoin(staff, eq(savedThemes.savedBy, staff.id))
        .leftJoin(sites, eq(savedThemes.savedFromSiteId, sites.id))
        .where(where)
        .orderBy(asc(sql`lower(${savedThemes.name})`), asc(savedThemes.id))
        .$dynamic(),
      limit,
      offset,
    );
    return rows.map(({ savedById, ...row }) => ({ ...row, canChange: mayChange(actor, savedById) }));
  });
}

/**
 * Save the Site's Theme as its Designer last saved it (published or not) to
 * the Workspace under a name. A name already used is refused unless the form
 * asks to replace that Saved theme.
 */
export async function saveThemeToWorkspace(db: Db, actor: Actor, siteId: string, form: FormData) {
  const site = await siteForDesign(db, actor, siteId);
  const name = String(form.get("name") ?? "").trim().replace(/\s+/g, " ");
  if (!name || name.length > SAVED_THEME_NAME_MAX) throw new WorkspaceError("saved-theme-name-missing", "name");
  const replace = form.get("replace") === "on";
  const theme = await loadSiteTheme(db, siteId, { preview: true });
  const values = { tokens: theme.tokens, customCss: theme.customCss, savedFromSiteId: siteId };
  const saved = await db.transaction(async (tx) => {
    const [existing] = await tx
      .select({ id: savedThemes.id, savedBy: savedThemes.savedBy })
      .from(savedThemes)
      .where(and(eq(savedThemes.workspaceId, actor.workspaceId), sql`lower(${savedThemes.name}) = lower(${name})`))
      .for("update");
    if (existing) {
      if (!replace) throw new WorkspaceError("saved-theme-name-taken", "name");
      if (!mayChange(actor, existing.savedBy)) throw new WorkspaceError("saved-theme-not-yours", "name");
      const updated = await tx.update(savedThemes).set({ ...values, name, updatedAt: new Date() }).where(eq(savedThemes.id, existing.id)).returning({ id: savedThemes.id });
      if (updated.length === 0) throw new WorkspaceError("saved-theme-not-found");
      return { id: existing.id, replaced: true };
    }
    const [row] = await tx
      .insert(savedThemes)
      .values({ workspaceId: actor.workspaceId, name, ...values, savedBy: actor.id })
      .onConflictDoNothing()
      .returning({ id: savedThemes.id });
    // Someone else saved that name a moment ago.
    if (!row) throw new WorkspaceError("saved-theme-name-taken", "name");
    return { id: row.id, replaced: false };
  });
  log.info("saved_theme.saved", { artistId: site.artistId, siteId, savedThemeId: saved.id, replaced: saved.replaced, staffId: actor.id });
  return saved;
}

/**
 * Start the Site's Theme from a Saved theme: its tokens and custom CSS are
 * copied in as the newest Theme version, unpublished until a Designer
 * publishes it. Returns the version's number, or null when the Site's
 * newest version is already the same.
 */
export async function applySavedTheme(db: Db, actor: Actor, siteId: string, savedThemeId: string) {
  const site = await siteForDesign(db, actor, siteId);
  const saved = await savedThemeOf(db, actor, savedThemeId);
  // Checked against today's rules, as a restored Theme version is.
  const tokens = parseTokens(saved.tokens);
  const css = checkCustomCss(saved.customCss);
  if (!tokens.ok || !css.ok) throw new WorkspaceError("saved-theme-unusable");
  const version = await addThemeVersion(db, actor, siteId, { tokens: tokens.tokens, customCss: css.css });
  if (version !== null) log.info("theme.saved", { artistId: site.artistId, siteId, version, change: "saved_theme", savedThemeId: saved.id });
  return version;
}

/** Delete a Saved theme. Sites started from it keep their Theme. */
export async function deleteSavedTheme(db: Db, actor: Actor, siteId: string, savedThemeId: string) {
  const site = await siteForDesign(db, actor, siteId);
  const saved = await savedThemeOf(db, actor, savedThemeId);
  if (!mayChange(actor, saved.savedBy)) throw new WorkspaceError("saved-theme-not-yours");
  await db.delete(savedThemes).where(eq(savedThemes.id, saved.id));
  log.info("saved_theme.deleted", { artistId: site.artistId, siteId, savedThemeId: saved.id, staffId: actor.id });
}

async function savedThemeOf(db: Db, actor: Actor, savedThemeId: string) {
  if (!isUuid(savedThemeId)) throw new WorkspaceError("saved-theme-not-found");
  const [saved] = await db
    .select()
    .from(savedThemes)
    .where(and(eq(savedThemes.id, savedThemeId), eq(savedThemes.workspaceId, actor.workspaceId)));
  if (!saved) throw new WorkspaceError("saved-theme-not-found");
  return saved;
}
