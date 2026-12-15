import { requireDesignCheckPassed } from "../ai/design-check-gate";
import { and, desc, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { customCssAttempts, pages, sites, staff, themeVersions } from "../db/schema";
import type { Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import { FormProblems } from "../admin/forms/problems";
import { log } from "../observability/log";
import { createPreviewLink, siteForDesign } from "../page-builder/page-builder";
import { checkCustomCss, CUSTOM_CSS_MAX_LENGTH, type CustomCssProblem } from "./custom-css";
import { DEFAULT_TOKENS, parseTokens, tokensFromForm, tokensOrDefaults, type ThemeTokens } from "./tokens";

/**
 * A Site's Theme (CONTEXT.md): its design tokens and custom CSS, kept
 * together as numbered versions. Saving either adds a version carrying the
 * other forward; publishing makes the newest one live. Like Page Drafts, changes
 * not yet published show only in previews. Every function that changes
 * anything checks the caller may design the Site.
 */

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** What a Site's stylesheet is built from. */
export type SiteTheme = { tokens: ThemeTokens; customCss: string };

/** Give a new Site its first Theme version, live, inside the transaction that makes the Site. */
export async function startSiteTheme(tx: Tx, siteId: string, theme: SiteTheme, createdBy: string | null = null) {
  await tx.insert(themeVersions).values({ siteId, number: 1, ...theme, createdBy });
  await tx.update(sites).set({ publishedThemeVersion: 1 }).where(eq(sites.id, siteId));
}
const DEFAULT_THEME: SiteTheme = { tokens: DEFAULT_TOKENS, customCss: "" };

/** A refused attempt is kept whole if it is up to twice the limit (so "too long" can still be trimmed in place). */
const ATTEMPT_MAX_LENGTH = CUSTOM_CSS_MAX_LENGTH * 2;

export const CSS_ERROR_CODES = {
  syntax: "css-syntax",
  html: "css-html",
  script: "css-script",
  import: "css-import",
  url: "css-url",
  "too-long": "css-too-long",
} as const satisfies Record<CustomCssProblem, string>;

export type ThemeVersionSummary = { number: number; createdAt: Date; createdBy: string | null; isPublished: boolean };

/** The Theme a Site shows: the published version to visitors, the newest saved one in previews. */
export async function loadSiteTheme(db: Db, siteId: string, options: { preview?: boolean } = {}): Promise<SiteTheme> {
  const [site] = await db.select({ published: sites.publishedThemeVersion }).from(sites).where(eq(sites.id, siteId));
  if (!site) return DEFAULT_THEME;
  if (!options.preview && site.published === null) return DEFAULT_THEME;
  const which = options.preview
    ? eq(themeVersions.siteId, siteId)
    : and(eq(themeVersions.siteId, siteId), eq(themeVersions.number, site.published!));
  const [version] = await db
    .select({ tokens: themeVersions.tokens, customCss: themeVersions.customCss })
    .from(themeVersions)
    .where(which)
    .orderBy(desc(themeVersions.number))
    .limit(1);
  return version ? { tokens: tokensOrDefaults(version.tokens), customCss: version.customCss } : DEFAULT_THEME;
}

/**
 * The Theme as its Designer edits it: the newest tokens and custom CSS,
 * every version, what is live, and their own last CSS that failed its check.
 */
export async function themeForDesign(db: Db, actor: Actor, siteId: string) {
  const site = await siteForDesign(db, actor, siteId);
  const [{ published }] = await db.select({ published: sites.publishedThemeVersion }).from(sites).where(eq(sites.id, siteId));
  const rows = await db
    .select({
      number: themeVersions.number,
      tokens: themeVersions.tokens,
      customCss: themeVersions.customCss,
      createdAt: themeVersions.createdAt,
      createdBy: staff.name,
    })
    .from(themeVersions)
    .leftJoin(staff, eq(themeVersions.createdBy, staff.id))
    .where(eq(themeVersions.siteId, siteId))
    .orderBy(desc(themeVersions.number));
  const [attempt] = await db
    .select({ css: customCssAttempts.css, createdAt: customCssAttempts.createdAt })
    .from(customCssAttempts)
    .where(and(eq(customCssAttempts.siteId, siteId), eq(customCssAttempts.staffId, actor.id)));
  const newest = rows[0]?.number ?? null;
  return {
    site,
    tokens: rows[0] ? tokensOrDefaults(rows[0].tokens) : DEFAULT_TOKENS,
    customCss: rows[0]?.customCss ?? "",
    // Only while nothing newer has been saved, by anyone: an old attempt must not overwrite later work.
    failedCssAttempt: attempt && (!rows[0] || attempt.createdAt > rows[0].createdAt) ? attempt.css : null,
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

/**
 * Save the Theme form as a new version and return its number, or null when
 * nothing changed. Refuses invalid or unreadable tokens.
 */
export async function saveTheme(db: Db, actor: Actor, siteId: string, form: FormData) {
  const site = await siteForDesign(db, actor, siteId);
  const result = tokensFromForm(form);
  if (!result.ok) throw new FormProblems(result.problems.map(({ field = "", code }) => ({ field, code })));
  const number = await addThemeVersion(db, actor, siteId, { tokens: result.tokens });
  if (number !== null) log.info("theme.saved", { artistId: site.artistId, siteId, version: number, change: "tokens" });
  return number;
}

/**
 * Save custom CSS as a new Theme version and return its number, or null
 * when nothing changed. CSS that fails its check is refused, naming the
 * line, and kept for its author to fix; it never reaches any Site.
 */
export async function saveCustomCss(db: Db, actor: Actor, siteId: string, form: FormData) {
  const site = await siteForDesign(db, actor, siteId);
  const submitted = form.get("customCss");
  const text = typeof submitted === "string" ? submitted : "";
  const checked = checkCustomCss(text);
  if (!checked.ok) {
    await db
      .insert(customCssAttempts)
      .values({ siteId, staffId: actor.id, css: text.slice(0, ATTEMPT_MAX_LENGTH) })
      .onConflictDoUpdate({
        target: [customCssAttempts.siteId, customCssAttempts.staffId],
        set: { css: text.slice(0, ATTEMPT_MAX_LENGTH), createdAt: new Date() },
      });
    log.info("theme.custom_css_refused", { artistId: site.artistId, siteId, reason: checked.reason, line: checked.line ?? null });
    throw new WorkspaceError(CSS_ERROR_CODES[checked.reason], "customCss", checked.line === undefined ? undefined : String(checked.line));
  }
  const number = await addThemeVersion(db, actor, siteId, { customCss: checked.css });
  await db.delete(customCssAttempts).where(and(eq(customCssAttempts.siteId, siteId), eq(customCssAttempts.staffId, actor.id)));
  if (number !== null) log.info("theme.saved", { artistId: site.artistId, siteId, version: number, change: "custom_css" });
  return number;
}

/**
 * Save an earlier version's tokens again as the newest version. A version
 * that no longer passes today's rules (say, its font left the library) is
 * refused rather than quietly replaced by the defaults.
 */
export async function restoreThemeVersion(db: Db, actor: Actor, siteId: string, versionNumber: string) {
  const site = await siteForDesign(db, actor, siteId);
  const number = /^\d{1,9}$/.test(versionNumber) ? Number(versionNumber) : null;
  const [version] = number !== null
    ? await db
        .select({ tokens: themeVersions.tokens, customCss: themeVersions.customCss })
        .from(themeVersions)
        .where(and(eq(themeVersions.siteId, siteId), eq(themeVersions.number, number)))
    : [];
  if (!version) throw new WorkspaceError("theme-version-not-found");
  const tokens = parseTokens(version.tokens);
  const css = checkCustomCss(version.customCss);
  if (!tokens.ok || !css.ok) throw new WorkspaceError("theme-version-unusable");
  const saved = await addThemeVersion(db, actor, siteId, { tokens: tokens.tokens, customCss: css.css });
  if (saved !== null) log.info("theme.saved", { artistId: site.artistId, siteId, version: saved, change: "restored", restoredFrom: number });
}

/**
 * Make the newest version live. `seenVersion` is the newest version when the
 * Designer last looked; if a colleague saved since, publishing is refused so
 * nothing goes live unseen. On a Site designed with AI, refused while the
 * design fails its accessibility check.
 */
export async function publishTheme(db: Db, actor: Actor, siteId: string, seenVersion: string) {
  const site = await siteForDesign(db, actor, siteId);
  // A design from Design with AI goes live only once it passes the accessibility check (#213).
  await requireDesignCheckPassed(db, siteId, "site");
  const version = await db.transaction(async (tx) => {
    const { published, newest } = await lockSiteTheme(tx, siteId);
    if (newest === null || newest.number === published) throw new WorkspaceError("nothing-to-publish");
    if (String(newest.number) !== seenVersion) throw new WorkspaceError("theme-changed");
    await tx.update(sites).set({ publishedThemeVersion: newest.number }).where(eq(sites.id, siteId));
    return newest.number;
  });
  log.info("theme.published", { artistId: site.artistId, siteId, version });
}

/**
 * A preview link for the Site's home Page. Like every preview, it shows both
 * unpublished Theme changes and the Page's own Draft, if it has one.
 */
export async function createThemePreviewLink(db: Db, actor: Actor, siteId: string) {
  const site = await siteForDesign(db, actor, siteId);
  const [home] = await db
    .select({ id: pages.id })
    .from(pages)
    .where(and(eq(pages.siteId, siteId), eq(pages.path, "/")));
  if (!home) throw new WorkspaceError("page-not-found");
  return { token: await createPreviewLink(db, actor, home.id), subdomain: site.subdomain };
}

/**
 * Add a version after the newest, taking from the newest whatever `change`
 * leaves out, or return null when nothing differs from the newest.
 */
export async function addThemeVersion(db: Db, actor: Actor, siteId: string, change: Partial<SiteTheme>) {
  return db.transaction(async (tx) => {
    const { newest } = await lockSiteTheme(tx, siteId);
    const current: SiteTheme = newest ? { tokens: tokensOrDefaults(newest.tokens), customCss: newest.customCss } : DEFAULT_THEME;
    const next: SiteTheme = { ...current, ...change };
    if (newest && JSON.stringify(next) === JSON.stringify(current)) return null;
    const number = (newest?.number ?? 0) + 1;
    await tx.insert(themeVersions).values({ siteId, number, ...next, createdBy: actor.id });
    return number;
  });
}

/** Lock the Site row, so versions are numbered and published one at a time. */
async function lockSiteTheme(tx: Tx, siteId: string) {
  const [site] = await tx.select({ published: sites.publishedThemeVersion }).from(sites).where(eq(sites.id, siteId)).for("update");
  if (!site) throw new WorkspaceError("site-not-found");
  const [newest] = await tx
    .select({ number: themeVersions.number, tokens: themeVersions.tokens, customCss: themeVersions.customCss })
    .from(themeVersions)
    .where(eq(themeVersions.siteId, siteId))
    .orderBy(desc(themeVersions.number))
    .limit(1);
  return { published: site.published, newest: newest ?? null };
}
