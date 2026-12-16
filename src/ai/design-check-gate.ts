import { createHash } from "node:crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { sites, themeVersions, type DesignCheck } from "../db/schema";
import { plainFailure } from "./page-checks";

/**
 * The publishing side of the design check (#213, src/ai/design-checks.ts),
 * kept apart so the Page builder and Themes can use it without importing
 * the creator.
 */

/** What a check records of the CSS it checked, to tell when it has changed since. */
export function cssFingerprint(css: string) {
  return createHash("sha256").update(css).digest("base64url").slice(0, 22);
}

/** The Site's last design check; null for a Site never designed with AI (or not checked yet). */
export async function siteDesignCheck(db: Db, siteId: string): Promise<DesignCheck | null> {
  const [row] = await db.select({ check: sites.designCheck }).from(sites).where(eq(sites.id, siteId));
  return row?.check ?? null;
}

/**
 * The check as it stands for the Site's newest CSS: a check of other CSS
 * (since edited by hand, say) is shown as not run, as publishing treats it.
 */
export async function currentDesignCheck(db: Db, siteId: string): Promise<DesignCheck | null> {
  const check = await siteDesignCheck(db, siteId);
  if (!check || check.state === "unchecked" || check.css === undefined) return check;
  const [newest] = await db.select({ css: themeVersions.customCss }).from(themeVersions).where(eq(themeVersions.siteId, siteId)).orderBy(desc(themeVersions.number)).limit(1);
  return check.css === cssFingerprint(newest?.css ?? "") ? check : { ...check, state: "unchecked", failures: [] };
}

/**
 * Refuse to publish while the design check of a Site designed with AI hasn't
 * passed: for one Page (by its address), or the whole Site (its Theme or
 * Site frame, shown on every Page). CSS changed since the check (by hand,
 * say) needs checking again, since it reaches every Page.
 */
export async function requireDesignCheckPassed(db: Db, siteId: string, page: { path: string } | "site") {
  const check = await siteDesignCheck(db, siteId);
  if (!check) return;
  const [newest] = await db.select({ css: themeVersions.customCss }).from(themeVersions).where(eq(themeVersions.siteId, siteId)).orderBy(desc(themeVersions.number)).limit(1);
  const newestCss = newest?.css ?? "";
  if (check.state === "unchecked" || (check.css !== undefined && check.css !== cssFingerprint(newestCss))) throw new WorkspaceError("design-check-not-run");
  if (check.state === "passed") return;
  const failing = page === "site" ? check.failures : check.failures.filter((f) => f.path === page.path);
  if (failing.length === 0) return;
  throw new WorkspaceError("design-check-failing", undefined, failing.map(plainFailure).join(" "));
}

/**
 * After a hand edit to a Site's CSS on the Look screen (#298): a Site never
 * checked is marked unchecked, so its Theme can't be published until the
 * Design check runs. A checked Site needs no mark: its check no longer
 * matches the CSS.
 */
export async function requireCheckAfterHandEdit(db: Db, siteId: string, now = new Date()) {
  const unchecked: DesignCheck = { state: "unchecked", checkedAt: now.toISOString(), failures: [] };
  await db.update(sites).set({ designCheck: unchecked }).where(and(eq(sites.id, siteId), isNull(sites.designCheck)));
}
