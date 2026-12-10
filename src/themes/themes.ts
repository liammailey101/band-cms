import { and, desc, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { pages, sites, staff, themeVersions } from "../db/schema";
import type { Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import { log } from "../observability/log";
import { createPreviewLink, siteForDesign } from "../page-builder/page-builder";
import { DEFAULT_TOKENS, tokensFromForm, tokensOrDefaults, type ThemeTokens } from "./tokens";

/**
 * A Site's Theme design tokens, kept as numbered versions. Saving adds a
 * version; publishing makes the newest one live. Like Page Drafts, changes
 * not yet published show only in previews. Every function that changes
 * anything checks the caller may design the Site.
 */

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

export type ThemeVersionSummary = { number: number; createdAt: Date; createdBy: string | null; isPublished: boolean };

/** The tokens a Site shows: the published version to visitors, the newest saved one in previews. */
export async function loadSiteTheme(db: Db, siteId: string, options: { preview?: boolean } = {}): Promise<ThemeTokens> {
  const [site] = await db.select({ published: sites.publishedThemeVersion }).from(sites).where(eq(sites.id, siteId));
  if (!site) return DEFAULT_TOKENS;
  if (!options.preview && site.published === null) return DEFAULT_TOKENS;
  const which = options.preview
    ? eq(themeVersions.siteId, siteId)
    : and(eq(themeVersions.siteId, siteId), eq(themeVersions.number, site.published!));
  const [version] = await db
    .select({ tokens: themeVersions.tokens })
    .from(themeVersions)
    .where(which)
    .orderBy(desc(themeVersions.number))
    .limit(1);
  return version ? tokensOrDefaults(version.tokens) : DEFAULT_TOKENS;
}

/** The Theme as its Designer edits it: the newest tokens, every version, and what is live. */
export async function themeForDesign(db: Db, actor: Actor, siteId: string) {
  const site = await siteForDesign(db, actor, siteId);
  const [{ published }] = await db.select({ published: sites.publishedThemeVersion }).from(sites).where(eq(sites.id, siteId));
  const rows = await db
    .select({ number: themeVersions.number, tokens: themeVersions.tokens, createdAt: themeVersions.createdAt, createdBy: staff.name })
    .from(themeVersions)
    .leftJoin(staff, eq(themeVersions.createdBy, staff.id))
    .where(eq(themeVersions.siteId, siteId))
    .orderBy(desc(themeVersions.number));
  const newest = rows[0]?.number ?? null;
  return {
    site,
    tokens: rows[0] ? tokensOrDefaults(rows[0].tokens) : DEFAULT_TOKENS,
    versions: rows.map(
      (row): ThemeVersionSummary => ({
        number: row.number,
        createdAt: row.createdAt,
        createdBy: row.createdBy,
        isPublished: row.number === published,
      }),
    ),
    publishedVersion: published,
    hasUnpublished: newest !== null && newest !== published,
  };
}

/** Save the Theme form as a new version, unless nothing changed. Refuses invalid or unreadable tokens. */
export async function saveTheme(db: Db, actor: Actor, siteId: string, form: FormData) {
  const site = await siteForDesign(db, actor, siteId);
  const result = tokensFromForm(form);
  if (!result.ok) throw new WorkspaceError(result.code, result.field);
  const number = await addVersion(db, actor, siteId, result.tokens);
  if (number !== null) log.info("theme.saved", { artistId: site.artistId, siteId, version: number });
}

/** Save an earlier version's tokens again as the newest version. */
export async function restoreThemeVersion(db: Db, actor: Actor, siteId: string, number: number) {
  const site = await siteForDesign(db, actor, siteId);
  const [version] = Number.isInteger(number)
    ? await db
        .select({ tokens: themeVersions.tokens })
        .from(themeVersions)
        .where(and(eq(themeVersions.siteId, siteId), eq(themeVersions.number, number)))
    : [];
  if (!version) throw new WorkspaceError("theme-version-not-found");
  const saved = await addVersion(db, actor, siteId, tokensOrDefaults(version.tokens));
  if (saved !== null) log.info("theme.saved", { artistId: site.artistId, siteId, version: saved, restoredFrom: number });
}

/** Make the newest version live. */
export async function publishTheme(db: Db, actor: Actor, siteId: string) {
  const site = await siteForDesign(db, actor, siteId);
  const version = await db.transaction(async (tx) => {
    const { published, newest } = await lockSiteTheme(tx, siteId);
    if (newest === null || newest.number === published) throw new WorkspaceError("nothing-to-publish");
    await tx.update(sites).set({ publishedThemeVersion: newest.number }).where(eq(sites.id, siteId));
    return newest.number;
  });
  log.info("theme.published", { artistId: site.artistId, siteId, version });
}

/** A preview link for the Site's home Page, which shows unpublished Theme changes too. */
export async function createThemePreviewLink(db: Db, actor: Actor, siteId: string) {
  await siteForDesign(db, actor, siteId);
  const [home] = await db
    .select({ id: pages.id })
    .from(pages)
    .where(and(eq(pages.siteId, siteId), eq(pages.path, "/")));
  if (!home) throw new WorkspaceError("page-not-found");
  return createPreviewLink(db, actor, home.id);
}

/** Add a version after the newest, or return null when the tokens equal the newest's. */
async function addVersion(db: Db, actor: Actor, siteId: string, tokens: ThemeTokens) {
  return db.transaction(async (tx) => {
    const { newest } = await lockSiteTheme(tx, siteId);
    if (newest && JSON.stringify(tokensOrDefaults(newest.tokens)) === JSON.stringify(tokens)) return null;
    const number = (newest?.number ?? 0) + 1;
    await tx.insert(themeVersions).values({ siteId, number, tokens, createdBy: actor.id });
    return number;
  });
}

/** Lock the Site row, so versions are numbered and published one at a time. */
async function lockSiteTheme(tx: Tx, siteId: string) {
  const [site] = await tx.select({ published: sites.publishedThemeVersion }).from(sites).where(eq(sites.id, siteId)).for("update");
  if (!site) throw new WorkspaceError("site-not-found");
  const [newest] = await tx
    .select({ number: themeVersions.number, tokens: themeVersions.tokens })
    .from(themeVersions)
    .where(eq(themeVersions.siteId, siteId))
    .orderBy(desc(themeVersions.number))
    .limit(1);
  return { published: site.published, newest: newest ?? null };
}
