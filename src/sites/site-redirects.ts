import { eq } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { sites } from "../db/schema";
import { log } from "../observability/log";
import { siteForDesign } from "../page-builder/page-builder";
import { MAX_REDIRECTS_LENGTH, parseRedirects, type RedirectRule } from "./redirects";

/** A Site's redirects as its Designers edit them. */
export async function redirectsForDesign(db: Db, actor: Actor, siteId: string) {
  const site = await siteForDesign(db, actor, siteId);
  const [row] = await db.select({ redirects: sites.redirects }).from(sites).where(eq(sites.id, site.id));
  return { site, redirects: row?.redirects ?? "" };
}

/** Save a Site's redirects from its form, refusing them all, naming the line, if one can't work. Live at once. */
export async function saveSiteRedirects(db: Db, actor: Actor, siteId: string, form: FormData) {
  const site = await siteForDesign(db, actor, siteId);
  const value = form.get("redirects");
  const text = (typeof value === "string" ? value : "").replace(/\r\n/g, "\n").trim();
  if (text.length > MAX_REDIRECTS_LENGTH) throw new WorkspaceError("redirects-too-long", "redirects");
  const parsed = parseRedirects(text);
  if (!parsed.ok) throw new WorkspaceError(parsed.problem.startsWith("Keep to") ? "redirects-too-long" : "redirect-invalid", "redirects", String(parsed.line));
  await db.update(sites).set({ redirects: text }).where(eq(sites.id, site.id));
  log.info("site.redirects_saved", { artistId: site.artistId, siteId: site.id, staffId: actor.id, count: parsed.rules.length });
}

/** The Site's redirects as rules, for serving. Saved text was checked, so a line that fails now is skipped rather than failing the Site. */
export async function loadRedirectRules(db: Pick<Db, "select">, siteId: string): Promise<RedirectRule[]> {
  const [row] = await db.select({ redirects: sites.redirects }).from(sites).where(eq(sites.id, siteId));
  const parsed = parseRedirects(row?.redirects ?? "");
  return parsed.ok ? parsed.rules : [];
}
