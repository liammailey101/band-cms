import { and, count, eq, gt } from "drizzle-orm";
import type { Db } from "../db/client";
import { artists, helpRequests, sites } from "../db/schema";
import type { Mailer } from "../email/mailer";
import { listVisibleArtists, type Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import { log } from "../observability/log";
import { platformOriginBeside } from "../platform/workspace-invitations";

/**
 * Get help (issue #218): a Staff member's request from any admin screen,
 * emailed to Band CMS support with the Workspace, Site, admin page and Plan.
 * Requests about a Site on a Plan with priority support (Pro) say PRIORITY in
 * the subject and get a reply within 1 working day; everyone else within 3.
 * Platform staff answer it from the Help requests inbox (help-inbox.ts).
 */

/** Plans whose Sites get priority support. Pro joins the Plans with issue #216; until then no Site has it. */
export const PRIORITY_PLANS: readonly string[] = ["pro"];

export const hasPrioritySupport = (plan: string | null) => plan !== null && PRIORITY_PLANS.includes(plan);

/** Working days to the first reply. */
export const replyDays = (priority: boolean) => (priority ? 1 : 3);

/** "within 1 working day" or "within 3 working days". */
export const replyPromise = (priority: boolean) => (priority ? "within 1 working day" : `within ${replyDays(false)} working days`);

export const HELP_MESSAGE_MAX = 5000;
/** Requests one Staff member may send an hour. */
export const HELP_REQUESTS_PER_HOUR = 5;

/** Where help requests go: SUPPORT_EMAIL, or a local address in development. */
export function supportAddress(env: Record<string, string | undefined> = process.env) {
  const configured = env.SUPPORT_EMAIL?.trim();
  if (configured) return configured;
  if (env.NODE_ENV === "production") throw new Error("SUPPORT_EMAIL is not set");
  return "support@bandcms.localhost";
}

/** `path` if it is an admin path in this Workspace (cut to 500 characters), else "": the only screens a request may link to. */
export function ownAdminPath(slug: string, path: string) {
  const own = path === `/${slug}` || path.startsWith(`/${slug}/`) || path.startsWith(`/${slug}?`);
  return own ? path.slice(0, 500) : "";
}

/** The Sites a Staff member may ask about: those of the Artists they work on, with each one's Plan. */
export async function sitesForHelp(db: Db, actor: Actor) {
  const visible = await listVisibleArtists(db, actor);
  if (visible.length === 0) return [];
  const rows = await db
    .select({ id: sites.id, name: sites.name, plan: sites.plan, artistId: sites.artistId, artistName: artists.name })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .where(eq(artists.workspaceId, actor.workspaceId));
  const ids = new Set(visible.map((a) => a.id));
  return rows.filter((row) => ids.has(row.artistId)).sort((a, b) => a.artistName.localeCompare(b.artistName) || a.name.localeCompare(b.name));
}

type HelpInput = {
  workspace: { id: string; name: string; slug: string };
  staff: Actor & { name: string; email: string };
  /** A Site id, or "" for none. */
  siteId: string;
  /** The admin path asked from. */
  page: string;
  message: string;
  /** "https://admin.bandcms.com", for the link to the page. */
  adminOrigin: string;
  to?: string;
  now?: Date;
};

/** Keep the request, then email it to support. Its reply promise, in working days. */
export async function sendHelpRequest(db: Db, mailer: Mailer, input: HelpInput): Promise<{ priority: boolean; days: number }> {
  const message = input.message.trim();
  if (message === "") throw new WorkspaceError("help-message-missing", "message");
  if (message.length > HELP_MESSAGE_MAX) throw new WorkspaceError("help-message-too-long", "message");

  let site: { id: string; name: string; plan: string; artistName: string } | null = null;
  if (input.siteId !== "") {
    site = (await sitesForHelp(db, input.staff)).find((s) => s.id === input.siteId) ?? null;
    if (!site) throw new WorkspaceError("help-site-unknown", "site");
  }

  // Known before anything is kept: an unset address in production is a set-up fault, not a failed email.
  const to = input.to ?? supportAddress();
  const now = input.now ?? new Date();
  const [{ sent }] = await db
    .select({ sent: count() })
    .from(helpRequests)
    .where(and(eq(helpRequests.staffId, input.staff.id), gt(helpRequests.createdAt, new Date(now.getTime() - 60 * 60 * 1000))));
  if (sent >= HELP_REQUESTS_PER_HOUR) {
    log.info("help.request_limited", { staffId: input.staff.id });
    throw new WorkspaceError("help-too-many", "message");
  }

  // Only admin paths in this Workspace: anything else is left out rather than linked.
  const page = ownAdminPath(input.workspace.slug, input.page);
  const priority = hasPrioritySupport(site?.plan ?? null);
  const [row] = await db
    .insert(helpRequests)
    .values({ workspaceId: input.workspace.id, staffId: input.staff.id, siteId: site?.id ?? null, page, plan: site?.plan ?? null, priority, message, createdAt: now, awaitingSince: now })
    .returning({ id: helpRequests.id });

  const about = site ? `${site.artistName}: ${site.name}` : "No one Site";
  try {
    await mailer.send({
      kind: "help-request",
      to,
      replyTo: input.staff.email,
      subject: `${priority ? "PRIORITY " : ""}Help: ${input.workspace.name} (${about})`,
      staffName: input.staff.name,
      workspaceName: input.workspace.name,
      siteName: about,
      plan: site ? site.plan : "None",
      message,
      link: page ? `${input.adminOrigin}${page}` : `${input.adminOrigin}/${input.workspace.slug}`,
      inboxLink: `${platformOriginBeside(input.adminOrigin)}/help-requests/${row.id}`,
    });
  } catch (error) {
    log.error("help.email_failed", error, { helpRequestId: row.id });
    throw new WorkspaceError("help-not-sent", "message");
  }
  await db.update(helpRequests).set({ emailStatus: "sent" }).where(eq(helpRequests.id, row.id));
  log.info("help.request_sent", { helpRequestId: row.id, priority, siteId: site?.id ?? null });
  return { priority, days: replyDays(priority) };
}
