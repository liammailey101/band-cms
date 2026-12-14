import { eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { sites, type DesignCheck } from "../db/schema";
import { siteAddress } from "../admin/paths";
import { log } from "../observability/log";
import { FRAME_PATH, siteDrafts } from "../page-builder/page-builder";
import { platformDomain } from "../routing/platform-domain";
import { designDraftsAddress, designDraftsToken } from "./design-preview";
import { configuredPageChecker, type PageChecker } from "./page-checks";

/**
 * Checking a design made with Design with AI for accessibility (#213), and
 * keeping what is left to fix on the Site. A Site whose last check didn't
 * pass can't publish the Pages that fail, or its Theme, until it does.
 *
 * The check opens the Site's drafts preview (with Sample content where the
 * Artist has none) in the server browser, so it needs the Site's own
 * address as the server reaches it.
 */

/** What a check needs: the browser checker, and where the server reaches a Site, by its subdomain. */
export type DesignCheckRun = { checker: PageChecker; siteOrigin: (subdomain: string) => string; now?: Date };

/**
 * The check as an admin request runs it: the server browser opens the Site
 * at the address the admin screens link to, or, with DESIGN_CHECK_ORIGIN,
 * by the Site's own name at the scheme, host and port the server really
 * answers on (for `npm start` and CI, where the admin's address isn't it).
 */
export function designCheckRun(adminOrigin: string): DesignCheckRun {
  const given = process.env.DESIGN_CHECK_ORIGIN;
  const internal = given ? new URL(given) : null;
  return {
    checker: configuredPageChecker(internal ? { sendNamesTo: internal.hostname } : {}),
    siteOrigin: (subdomain) => siteAddress(internal?.origin ?? adminOrigin, subdomain, platformDomain()),
  };
}

/** At most this many Pages are checked at once (each at two widths), home first. */
export const CHECKED_PAGES_MAX = 12;

/** Every Page a design check covers: the Site's Pages but the frame (shown around each) and Detail layouts, home first. */
export function checkablePaths(paths: string[]) {
  const pages = paths.filter((p) => p !== FRAME_PATH && !p.includes("{"));
  return [...pages.filter((p) => p === "/"), ...pages.filter((p) => p !== "/")].slice(0, CHECKED_PAGES_MAX);
}

/**
 * Check the Site as its Drafts hold it, and keep the result. `changed` names
 * the Pages a step changed, when it changed no CSS and not the frame; only
 * those are checked again, and what was found on the others is kept.
 * Otherwise every Page is checked.
 */
export async function checkDesign(db: Db, siteId: string, sessionId: string, run: DesignCheckRun, changed: string[] | "all" = "all"): Promise<DesignCheck> {
  const now = run.now ?? new Date();
  const [{ previous, subdomain }] = await db.select({ previous: sites.designCheck, subdomain: sites.subdomain }).from(sites).where(eq(sites.id, siteId));
  const onSite = checkablePaths((await siteDrafts(db, siteId)).map((p) => p.path));
  // Pages not checked again keep what was found on them, so only a Site checked in full before is checked in part.
  const partly = changed !== "all" && previous !== null && previous.state !== "unchecked";
  const paths = partly ? onSite.filter((p) => changed.includes(p)) : onSite;
  const token = designDraftsToken(sessionId, now);
  const siteOrigin = run.siteOrigin(subdomain);
  const result = paths.length === 0 ? { ok: true as const, failures: [] } : await run.checker.check(paths.map((path) => ({ path, url: designDraftsAddress(siteOrigin, token, path) })));
  const kept = partly ? previous.failures.filter((f) => onSite.includes(f.path) && !paths.includes(f.path)) : [];
  const check: DesignCheck = result.ok
    ? { state: kept.length + result.failures.length > 0 ? "failed" : "passed", checkedAt: now.toISOString(), failures: [...kept, ...result.failures] }
    : { state: "unchecked", checkedAt: now.toISOString(), failures: previous?.failures ?? [] };
  await db.update(sites).set({ designCheck: check }).where(eq(sites.id, siteId));
  if (result.ok) log.info("design.checked", { siteId, designSessionId: sessionId, pages: paths.length, state: check.state, failures: check.failures.length, rules: [...new Set(check.failures.map((f) => f.rule))].join(",") });
  else log.warn("design.check_failed", { siteId, designSessionId: sessionId, reason: result.reason });
  return check;
}
