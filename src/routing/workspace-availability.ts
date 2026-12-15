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
 * law doesn't let wait). A Closed Workspace's admin is shut altogether (#274). Checked in the proxy, so every Site address and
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

/** For an admin request: the Workspace slug it is in, and whether it would make a change a suspension stops. Null outside any Workspace (`/_jobs/…`, `/_stripe/…`). */
export function adminRequestIn(method: string, pathname: string) {
  const [, segment, ...rest] = pathname.split("/");
  if (!segment || segment.startsWith("_") || segment.startsWith("%5F")) return null;
  let slug = segment;
  try {
    slug = decodeURIComponent(segment);
  } catch {}
  const reads = method === "GET" || method === "HEAD" || method === "OPTIONS";
  const inside = rest.join("/");
  return { slug, reads, changes: !reads && !STILL_ALLOWED.some((allowed) => allowed.test(inside)), signsOut: inside === "sign-out", exitsViewAs: inside === "view-as/exit" };
}

/** How long the proxy reuses an answer for a Site: paying lifts a suspension "at once", give or take this. */
const REMEMBER_MS = 10_000;
type WorkspaceState = "open" | "suspended" | "closed";
const remembered = new Map<string, { state: WorkspaceState; until: number }>();

async function remember(key: string, look: () => Promise<WorkspaceState>) {
  const now = Date.now();
  const known = remembered.get(key);
  if (known && known.until > now) return known.state;
  const state = await look();
  if (remembered.size > 5000) remembered.clear();
  remembered.set(key, { state, until: now + REMEMBER_MS });
  return state;
}

const stateColumns = { suspendedAt: workspaces.suspendedAt, closedAt: workspaces.closedAt };
const stateOf = (row: { suspendedAt: Date | null; closedAt: Date | null } | undefined): WorkspaceState => (row?.closedAt ? "closed" : row?.suspendedAt ? "suspended" : "open");

/** Whether the Site at this host belongs to a Suspended or Closed Workspace. False for hosts that aren't a Site. */
export function siteIsOffline(db: Db, host: string, platformDomain: string) {
  const subdomain = platformSubdomain(host, platformDomain);
  if (!subdomain) return Promise.resolve(false);
  const state = remember(`site:${subdomain}`, async () => {
    const [row] = await db.select(stateColumns).from(sites).innerJoin(artists, eq(sites.artistId, artists.id)).innerJoin(workspaces, eq(artists.workspaceId, workspaces.id)).where(eq(sites.subdomain, subdomain));
    return stateOf(row);
  });
  return state.then((found) => found !== "open");
}

/** Whether the Workspace with this admin slug is open, Suspended or Closed. Looked up every time: admin requests are few, and a change shows at once. */
export async function workspaceState(db: Db, slug: string) {
  const [row] = await db.select(stateColumns).from(workspaces).where(eq(workspaces.slug, slug.toLowerCase()));
  return stateOf(row);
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

/** The admin's own fetches (autosave, JSON forms) read a refusal's `message`. */
const wantsJson = (headers: Headers) => (headers.get("accept") ?? "").includes("json") || headers.has(AUTOSAVE_HEADER);

const REFUSED_WORDS = "This Workspace is suspended, so changes can't be saved and its Sites are unavailable. Nothing has been deleted.";

/**
 * What a change in a Suspended Workspace's admin gets: why, and where to go
 * next. As JSON (`message`, as the admin's own JSON refusals) for the
 * admin's fetches, such as autosave, so they can say so.
 */
export function adminChangeRefusedResponse(slug: string, headers: Headers) {
  if (wantsJson(headers)) return Response.json({ error: "workspace-suspended", field: null, message: REFUSED_WORDS }, { status: 403, headers: { "cache-control": "no-store" } });
  const billing = `/${encodeURIComponent(slug)}/billing`;
  return new Response(page("This Workspace is suspended", `<p>${REFUSED_WORDS.replace("can't", "can&#39;t")} See <a href="${billing}">Billing</a> for what to do next.</p>`), {
    status: 403,
    headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" },
  });
}

const CLOSED_WORDS = "This Workspace is closed: its Sites are offline and its admin can no longer be used.";

/** Every admin address of a Closed Workspace but signing out: it has left Band CMS. JSON for the admin's fetches. */
export function adminClosedResponse(headers: Headers, supportEmail = process.env.SUPPORT_EMAIL) {
  if (wantsJson(headers)) return Response.json({ error: "workspace-closed", field: null, message: CLOSED_WORDS }, { status: 403, headers: { "cache-control": "no-store" } });
  const contact = supportEmail ? `<a href="mailto:${encodeURI(supportEmail)}">${supportEmail.replace(/[<>&"]/g, "")}</a>` : "Band CMS support";
  return new Response(
    page("This Workspace is closed", `<p>Its Sites are offline and its admin can no longer be used. To reopen it within 90 days of closing, or to get a copy of its Artists' content, email ${contact}.</p>`),
    { status: 403, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } },
  );
}

const VIEW_AS_WORDS = "You're viewing this Workspace as an owner, read-only: nothing can be changed. Exit View as to stop.";

/** Any change while Platform staff View as (ADR 0013): read-only on every route. */
export function viewAsChangeRefusedResponse(headers: Headers) {
  if (wantsJson(headers)) return Response.json({ error: "view-as-read-only", field: null, message: VIEW_AS_WORDS }, { status: 403, headers: { "cache-control": "no-store" } });
  return new Response(page("Read-only while viewing as an owner", `<p>${VIEW_AS_WORDS.replace("You're", "You&#39;re")}</p>`), { status: 403, headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}
