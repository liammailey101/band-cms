import { eq } from "drizzle-orm";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { sites, type DesignCheck } from "../db/schema";
import { plainFailure } from "./page-checks";

/**
 * The publishing side of the design check (#213, src/ai/design-checks.ts),
 * kept apart so the Page builder and Themes can use it without importing
 * the creator.
 */

/** The Site's last design check; null for a Site never designed with AI (or not checked yet). */
export async function siteDesignCheck(db: Db, siteId: string): Promise<DesignCheck | null> {
  const [row] = await db.select({ check: sites.designCheck }).from(sites).where(eq(sites.id, siteId));
  return row?.check ?? null;
}

/** Refuse to publish while the design check of a Site designed with AI hasn't passed: for one Page (by its address), or the whole Site (its Theme or Site frame, shown on every Page). */
export async function requireDesignCheckPassed(db: Db, siteId: string, page: { path: string } | "site") {
  const check = await siteDesignCheck(db, siteId);
  if (!check || check.state === "passed") return;
  if (check.state === "unchecked") throw new WorkspaceError("design-check-not-run");
  const failing = page === "site" ? check.failures : check.failures.filter((f) => f.path === page.path);
  if (failing.length === 0) return;
  throw new WorkspaceError("design-check-failing", undefined, failing.map(plainFailure).join(" "));
}
