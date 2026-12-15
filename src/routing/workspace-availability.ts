import { eq } from "drizzle-orm";
import { AUTOSAVE_HEADER } from "../admin/autosave";
import type { Db } from "../db/client";
import { artists, sites, workspaces } from "../db/schema";
import { platformSubdomain } from "../sites/resolve-site";

/**
 * What a Suspended or Closed Workspace (CONTEXT.md) can still do (#273):
 * its Sites answer only with a plain "temporarily unavailable" page, and its
 * admin is read-only apart from signing in and out, Billing, Get help,
 * screen preferences and exports (with deleting a Fan on request, which the
 * law doesn't let wait). Checked in the proxy, so every Site address and
 * every admin form is covered, whatever route serves it.
 */

/** Paths under `/<workspace>/` that still take changes while it is Suspended. */
const STILL_ALLOWED = [
  /^sign-in(\/|$)/,
  /^sign-out$/,
  /^theme-preference$/,
  /^list-view$/,
  /^page-size$/,
  /^billing(\/|$)/,
  /^help(\/|$)/,
  /^artists\/[^/]+\/export$/,
  /^artists\/[^/]+\/fans\/export$/,
  /^artists\/[^/]+\/fans\/[^/]+\/(export|delete\/confirm)$/,
  // Previews only read: a private link to see a Page or Theme as it would look.
  /\/preview$/,
];

/** For an admin request: the Workspace slug a change would be made in, or null when the request changes nothing a suspension stops. */
export function blockableAdminChange(method: string, pathname: string) {
  if (method === "GET" || method === "HEAD" || method === "OPTIONS") return null;
  const [, slug, ...rest] = pathname.split("/");
  if (!slug || slug.startsWith("_") || slug.startsWith("%5F")) return null;
  const inside = rest.join("/");
  if (STILL_ALLOWED.some((allowed) => allowed.test(inside))) return null;
  try {
    return decodeURIComponent(slug);
  } catch {
    return slug;
  }
}

/** How long the proxy reuses an answer: paying lifts a suspension "at once", give or take this. */
const REMEMBER_MS = 10_000;
const remembered = new Map<string, { offline: boolean; until: number }>();

async function rememberOffline(key: string, look: () => Promise<boolean>) {
  const now = Date.now();
  const known = remembered.get(key);
  if (known && known.until > now) return known.offline;
  const offline = await look();
  if (remembered.size > 5000) remembered.clear();
  remembered.set(key, { offline, until: now + REMEMBER_MS });
  return offline;
}

const offlineWhen = { suspendedAt: workspaces.suspendedAt, closedAt: workspaces.closedAt };
const isOffline = (row: { suspendedAt: Date | null; closedAt: Date | null } | undefined) => Boolean(row && (row.suspendedAt || row.closedAt));

/** Whether the Site at this host belongs to a Suspended or Closed Workspace. False for hosts that aren't a Site. */
export function siteIsOffline(db: Db, host: string, platformDomain: string) {
  const subdomain = platformSubdomain(host, platformDomain);
  if (!subdomain) return Promise.resolve(false);
  return rememberOffline(`site:${subdomain}`, async () => {
    const [row] = await db.select(offlineWhen).from(sites).innerJoin(artists, eq(sites.artistId, artists.id)).innerJoin(workspaces, eq(artists.workspaceId, workspaces.id)).where(eq(sites.subdomain, subdomain));
    return isOffline(row);
  });
}

/** Whether the Workspace with this admin slug is Suspended or Closed. */
export function workspaceIsOffline(db: Db, slug: string) {
  return rememberOffline(`workspace:${slug}`, async () => {
    const [row] = await db.select(offlineWhen).from(workspaces).where(eq(workspaces.slug, slug.toLowerCase()));
    return isOffline(row);
  });
}

const PAGE_STYLE = "body{margin:0;font-family:system-ui,sans-serif;background:#fff;color:#1a1a1a;display:grid;min-height:100vh;place-items:center}main{max-width:32rem;padding:2rem}h1{font-size:1.5rem;margin:0 0 .75rem}p{margin:0;line-height:1.5}a{color:#1d3fcc}@media (prefers-color-scheme:dark){body{background:#111;color:#f2f2f2}a{color:#9db4ff}}";

function page(title: string, body: string) {
  return `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta name="robots" content="noindex"><title>${title}</title><style>${PAGE_STYLE}</style></head><body><main><h1>${title}</h1>${body}</main></body></html>`;
}

/** What a Suspended or Closed Workspace's Sites show: nothing about why (503, kept out of search engines). */
export function siteUnavailableResponse() {
  return new Response(page("This site is temporarily unavailable", "<p>Please try again later.</p>"), {
    status: 503,
    headers: { "content-type": "text/html; charset=utf-8", "x-robots-tag": "noindex", "retry-after": "86400", "cache-control": "no-store" },
  });
}

const REFUSED_WORDS = "This Workspace is suspended, so changes can't be saved and its Sites are unavailable. Nothing has been deleted.";

/**
 * What a change in a Suspended Workspace's admin gets: why, and where to go
 * next. As JSON (`message`, as the admin's own JSON refusals) for the
 * admin's fetches, such as autosave, so they can say so.
 */
export function adminChangeRefusedResponse(slug: string, headers: Headers) {
  const wantsJson = (headers.get("accept") ?? "").includes("json") || headers.has(AUTOSAVE_HEADER);
  if (wantsJson) return Response.json({ error: "workspace-suspended", field: null, message: REFUSED_WORDS }, { status: 403, headers: { "cache-control": "no-store" } });
  const billing = `/${encodeURIComponent(slug)}/billing`;
  return new Response(page("This Workspace is suspended", `<p>${REFUSED_WORDS.replace("can't", "can&#39;t")} See <a href="${billing}">Billing</a> for what to do next.</p>`), {
    status: 403,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}
