import { randomBytes } from "node:crypto";
import { and, asc, count, desc, eq, or, sql, type SQL } from "drizzle-orm";
import type { ListFilter, ListFilterSpec } from "../admin/lists/list-filter";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { containing } from "../db/like";
import { fetchPage, limited, type PageRequest } from "../db/paging";
import { artists, helpMessages, helpRequests, sites, staff, workspaces, type HelpStatus } from "../db/schema";
import type { Mailer } from "../email/mailer";
import { log } from "../observability/log";
import { PlatformError } from "../platform/platform-error";
import { recordPlatformChange } from "../platform/platform-log";
import type { SignedInPlatformStaff } from "../platform/sign-in";
import { HELP_MESSAGE_MAX, replyDays, supportAddress } from "./help";

/**
 * The Help requests inbox (#276): Get help requests in the Platform admin,
 * New / Waiting on customer / Closed, Pro first with a reply-due time.
 * Platform staff reply there and the customer gets it by email; the
 * customer's email reply (to a tagged reply-to address) or reply under Get
 * help threads back into the same request and makes it New again.
 */

export const HELP_STATUSES = ["new", "waiting", "closed"] as const satisfies readonly HelpStatus[];
export const HELP_STATUS_NAMES: Record<HelpStatus, string> = { new: "New", waiting: "Waiting on customer", closed: "Closed" };

/** The inbox's filter bar: search, status and priority. Usual order: who has waited longest for a reply, Pro first. */
export const HELP_INBOX_FILTERS: ListFilterSpec = {
  search: { label: "Search messages, Workspaces and Staff names and emails" },
  filters: [
    { name: "status", label: "Status", choices: HELP_STATUSES.map((value) => ({ value, label: HELP_STATUS_NAMES[value] })) },
    { name: "priority", label: "Support", choices: [{ value: "priority", label: "Priority (Pro)" }, { value: "standard", label: "Standard" }] },
  ],
  sorts: [
    { value: "due", label: "Reply due first" },
    { value: "newest", label: "Newest first" },
  ],
};

const DAY_MS = 24 * 60 * 60 * 1000;

/** `days` working days (Monday to Friday) after `from`. UK bank holidays aren't counted out. */
export function addWorkingDays(from: Date, days: number) {
  const at = new Date(from);
  // From a weekend, the clock starts on Monday morning.
  while (at.getUTCDay() === 0 || at.getUTCDay() === 6) {
    at.setTime(at.getTime() + DAY_MS);
    at.setUTCHours(9, 0, 0, 0);
  }
  for (let left = days; left > 0; ) {
    at.setTime(at.getTime() + DAY_MS);
    if (at.getUTCDay() !== 0 && at.getUTCDay() !== 6) left -= 1;
  }
  return at;
}

/** When a reply is due: 1 working day after the customer started waiting on Pro, 3 otherwise. Null when nobody is waiting on Band CMS. */
export function replyDueAt(request: { status: HelpStatus; priority: boolean; awaitingSince: Date | null }) {
  if (request.status !== "new" || !request.awaitingSince) return null;
  return addWorkingDays(request.awaitingSince, replyDays(request.priority));
}

function inboxWhere(filter: ListFilter) {
  const q = filter.q ? containing(filter.q) : null;
  return and(
    q ? or(sql`${helpRequests.message} ilike ${q}`, sql`${workspaces.name} ilike ${q}`, sql`${staff.email} ilike ${q}`, sql`${staff.name} ilike ${q}`) : undefined,
    filter.status ? eq(helpRequests.status, filter.status as HelpStatus) : undefined,
    filter.priority ? eq(helpRequests.priority, filter.priority === "priority") : undefined,
  );
}

/** Reply due first: New before Waiting before Closed; within New, Pro first, then who has waited longest. */
const DUE_ORDER: SQL[] = [
  sql`case ${helpRequests.status} when 'new' then 0 when 'waiting' then 1 else 2 end`,
  desc(helpRequests.priority),
  sql`${helpRequests.awaitingSince} asc nulls last`,
  desc(helpRequests.createdAt),
];

/** The inbox, a page at a time, with each request's Workspace, who asked and when a reply is due. */
export async function listHelpRequests(db: Db, filter: ListFilter, page: PageRequest) {
  const where = inboxWhere(filter);
  const paged = await fetchPage(
    page,
    async () =>
      (
        await db
          .select({ n: count() })
          .from(helpRequests)
          .innerJoin(workspaces, eq(helpRequests.workspaceId, workspaces.id))
          .leftJoin(staff, eq(helpRequests.staffId, staff.id))
          .where(where)
      )[0].n,
    (limit, offset) =>
      limited(
        db
          .select({
            id: helpRequests.id,
            status: helpRequests.status,
            priority: helpRequests.priority,
            awaitingSince: helpRequests.awaitingSince,
            createdAt: helpRequests.createdAt,
            message: helpRequests.message,
            workspaceId: workspaces.id,
            workspaceName: workspaces.name,
            staffName: staff.name,
          })
          .from(helpRequests)
          .innerJoin(workspaces, eq(helpRequests.workspaceId, workspaces.id))
          .leftJoin(staff, eq(helpRequests.staffId, staff.id))
          .where(where)
          .orderBy(...(filter.sort === "newest" ? [desc(helpRequests.createdAt), asc(helpRequests.id)] : [...DUE_ORDER, asc(helpRequests.id)]))
          .$dynamic(),
        limit,
        offset,
      ),
  );
  return { ...paged, items: paged.items.map((item) => ({ ...item, replyDue: replyDueAt(item) })) };
}

/** One request with its whole conversation, oldest first. Null when there is no such request. */
export async function helpRequestDetail(db: Db, id: string) {
  if (!isUuid(id)) return null;
  const [request] = await db
    .select({
      request: helpRequests,
      workspace: { id: workspaces.id, name: workspaces.name, slug: workspaces.slug },
      staff: { id: staff.id, name: staff.name, email: staff.email },
      site: { id: sites.id, name: sites.name },
      artistName: artists.name,
    })
    .from(helpRequests)
    .innerJoin(workspaces, eq(helpRequests.workspaceId, workspaces.id))
    .leftJoin(staff, eq(helpRequests.staffId, staff.id))
    .leftJoin(sites, eq(helpRequests.siteId, sites.id))
    .leftJoin(artists, eq(sites.artistId, artists.id))
    .where(eq(helpRequests.id, id));
  if (!request) return null;
  const messages = await db.select().from(helpMessages).where(eq(helpMessages.helpRequestId, id)).orderBy(asc(helpMessages.createdAt), asc(helpMessages.id));
  return { ...request, messages, replyDue: replyDueAt(request.request) };
}

/** The address a request's replies come back to: SUPPORT_EMAIL with the request's tag, such as support+3f9a…@bandcms.com. */
export function replyAddress(replyKey: string, support = supportAddress()) {
  const at = support.lastIndexOf("@");
  return `${support.slice(0, at)}+${replyKey}${support.slice(at)}`;
}

/** The subject of the emails about a request: its first words. */
export function helpSubject(message: string) {
  const firstLine = message.trim().split(/\r?\n/)[0];
  return firstLine.length > 60 ? `${firstLine.slice(0, 57).trimEnd()}...` : firstLine;
}

function checkedBody(body: string, missing: () => Error, tooLong: () => Error) {
  const text = body.trim();
  if (text === "") throw missing();
  if (text.length > HELP_MESSAGE_MAX) throw tooLong();
  return text;
}

type ReplyOptions = { mailer: Mailer; adminOrigin: string; now?: Date; support?: string };

/**
 * Platform staff answer a request: the customer is emailed, with a reply-to
 * address that threads their answer back. It then waits on the customer,
 * or is closed with `close`.
 */
export async function replyAsPlatform(db: Db, actor: SignedInPlatformStaff, input: { requestId: string; body: string; close: boolean }, options: ReplyOptions) {
  const body = checkedBody(input.body, () => new PlatformError("help-reply-missing", "body"), () => new PlatformError("help-reply-too-long", "body"));
  const detail = await helpRequestDetail(db, input.requestId);
  if (!detail) throw new PlatformError("help-request-not-found");
  const now = options.now ?? new Date();
  // Kept first, then emailed: the database isn't held open for the email.
  const { messageId, replyKey } = await db.transaction(async (tx) => {
    const [message] = await tx
      .insert(helpMessages)
      .values({ helpRequestId: detail.request.id, fromCustomer: false, platformStaffId: actor.id, authorName: actor.name, body, createdAt: now })
      .returning({ id: helpMessages.id });
    // The first reply's key stays, even when two people answer at once.
    const [updated] = await tx
      .update(helpRequests)
      .set({ status: input.close ? "closed" : "waiting", awaitingSince: null, replyKey: sql`coalesce(${helpRequests.replyKey}, ${randomBytes(9).toString("hex")})` })
      .where(eq(helpRequests.id, detail.request.id))
      .returning({ replyKey: helpRequests.replyKey });
    return { messageId: message.id, replyKey: updated.replyKey! };
  });
  if (detail.staff) {
    try {
      await options.mailer.send({
        kind: "help-reply",
        to: detail.staff.email,
        replyTo: replyAddress(replyKey, options.support),
        subject: `Re: ${helpSubject(detail.request.message)}`,
        workspaceName: detail.workspace.name,
        fromName: actor.name,
        body,
        link: `${options.adminOrigin.replace(/\/$/, "")}/${detail.workspace.slug}/help/requests/${detail.request.id}`,
      });
    } catch (error) {
      // Not emailed, so not kept: the request is as it was, and Platform staff try again.
      await db.transaction(async (tx) => {
        await tx.delete(helpMessages).where(eq(helpMessages.id, messageId));
        await tx.update(helpRequests).set({ status: detail.request.status, awaitingSince: detail.request.awaitingSince, replyKey: detail.request.replyKey }).where(eq(helpRequests.id, detail.request.id));
      });
      throw error;
    }
  }
  log.info("help.replied", { helpRequestId: detail.request.id, closed: input.close, emailed: detail.staff !== null });
  return { emailed: detail.staff !== null };
}

/** Close a request, or open it again (as New, waiting on Band CMS from now). */
export async function setHelpStatusAs(db: Db, actor: SignedInPlatformStaff, input: { requestId: string; status: "closed" | "new" }, now = new Date()) {
  if (!isUuid(input.requestId)) throw new PlatformError("help-request-not-found");
  await db.transaction(async (tx) => {
    const [changed] = await tx
      .update(helpRequests)
      .set(input.status === "closed" ? { status: "closed", awaitingSince: null } : { status: "new", awaitingSince: now })
      .where(eq(helpRequests.id, input.requestId))
      .returning({ id: helpRequests.id, message: helpRequests.message, workspaceId: helpRequests.workspaceId });
    if (!changed) throw new PlatformError("help-request-not-found");
    const [workspace] = await tx.select({ id: workspaces.id, name: workspaces.name }).from(workspaces).where(eq(workspaces.id, changed.workspaceId));
    await recordPlatformChange(tx, {
      actor: { id: actor.id, name: actor.name },
      kind: input.status === "closed" ? "help_request.closed" : "help_request.reopened",
      summary: `${input.status === "closed" ? "Closed" : "Opened again"} the help request "${helpSubject(changed.message)}"`,
      workspace,
      details: { helpRequestId: changed.id },
    });
  });
  log.info("help.status_changed", { helpRequestId: input.requestId, status: input.status, platformStaffId: actor.id });
}

type Asker = { id: string; name: string; isOwner: boolean; workspaceId: string };

/** Which requests a Staff member sees under Get help: their own, or every one in the Workspace for owners. */
function visibleTo(asker: Asker) {
  return and(eq(helpRequests.workspaceId, asker.workspaceId), asker.isOwner ? undefined : eq(helpRequests.staffId, asker.id));
}

/** A Staff member's requests under Get help, newest first, with who asked and how many replies. */
export async function ownHelpRequests(db: Db, asker: Asker) {
  return db
    .select({
      id: helpRequests.id,
      status: helpRequests.status,
      message: helpRequests.message,
      createdAt: helpRequests.createdAt,
      staffName: staff.name,
      replies: sql<number>`(select count(*)::int from ${helpMessages} where ${helpMessages.helpRequestId} = ${helpRequests.id} and not ${helpMessages.fromCustomer})`,
    })
    .from(helpRequests)
    .leftJoin(staff, eq(helpRequests.staffId, staff.id))
    .where(visibleTo(asker))
    .orderBy(desc(helpRequests.createdAt))
    .limit(50);
}

/** One of the Staff member's requests with its conversation; null when it isn't theirs to see. */
export async function ownHelpRequest(db: Db, asker: Asker, id: string) {
  if (!isUuid(id)) return null;
  const [visible] = await db.select({ id: helpRequests.id }).from(helpRequests).where(and(eq(helpRequests.id, id), visibleTo(asker)));
  return visible ? helpRequestDetail(db, id) : null;
}

type CustomerReply = { requestId: string; authorName: string; body: string };

/** Keep a customer's answer: the request is New again, and support hears of it. */
async function addCustomerReply(db: Db, reply: CustomerReply, options: { mailer: Mailer; platformOrigin: string; now?: Date; support?: string }) {
  const now = options.now ?? new Date();
  const detail = await helpRequestDetail(db, reply.requestId);
  if (!detail) return false;
  await db.transaction(async (tx) => {
    await tx.insert(helpMessages).values({ helpRequestId: reply.requestId, fromCustomer: true, authorName: reply.authorName, body: reply.body, createdAt: now });
    // Still waiting since an earlier unanswered message, if there is one.
    await tx
      .update(helpRequests)
      .set({ status: "new", awaitingSince: sql`coalesce(${helpRequests.awaitingSince}, ${now.toISOString()}::timestamptz)` })
      .where(eq(helpRequests.id, reply.requestId));
  });
  try {
    await options.mailer.send({
      kind: "help-customer-replied",
      to: options.support ?? supportAddress(),
      subject: `${detail.request.priority ? "PRIORITY " : ""}Re: ${helpSubject(detail.request.message)} (${detail.workspace.name})`,
      workspaceName: detail.workspace.name,
      staffName: reply.authorName,
      body: reply.body,
      link: `${options.platformOrigin.replace(/\/$/, "")}/help-requests/${reply.requestId}`,
    });
  } catch (error) {
    // Kept and shown in the inbox either way.
    log.error("help.notify_failed", error, { helpRequestId: reply.requestId });
  }
  log.info("help.customer_replied", { helpRequestId: reply.requestId });
  return true;
}

/** A Staff member answers one of their requests from Get help. */
export async function replyAsCustomer(db: Db, asker: Asker, input: { requestId: string; body: string }, options: { mailer: Mailer; platformOrigin: string; now?: Date; support?: string }) {
  const body = checkedBody(input.body, () => new WorkspaceError("help-message-missing", "message"), () => new WorkspaceError("help-message-too-long", "message"));
  if (!(await ownHelpRequest(db, asker, input.requestId))) throw new WorkspaceError("help-request-not-found");
  await addCustomerReply(db, { requestId: input.requestId, authorName: asker.name, body }, options);
}

/** An email that arrived for the support address, as an inbound-email service hands it over. */
export type InboundEmail = { from: string; to: string[]; subject: string; text: string };

/** The email address in `Name <a@b.c>` or `a@b.c`, lower case. */
function addressOf(header: string) {
  return (/<([^>]+)>/.exec(header)?.[1] ?? header).trim().toLowerCase();
}

/**
 * The new part of an email reply: up to the quoted earlier message ("On …
 * wrote:", over one or two lines; an Outlook "Original Message" or "____"
 * rule; or the quoted lines at the end). The whole text when nothing is left.
 */
export function newPartOf(text: string) {
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  const isQuoteStart = (i: number) => {
    const line = lines[i].trim();
    if (/^On .+wrote:$/.test(line) || /^-{2,}\s*Original Message\s*-{2,}$/i.test(line) || /^_{10,}$/.test(line)) return true;
    if (/^On /.test(line) && /wrote:$/.test(lines[i + 1]?.trim() ?? "")) return true;
    // Quoted lines only when nothing but quoted or blank lines follows.
    return lines[i].startsWith(">") && lines.slice(i).every((l) => l.startsWith(">") || l.trim() === "");
  };
  const cut = lines.findIndex((_, i) => isQuoteStart(i));
  const kept = (cut === -1 ? lines : lines.slice(0, cut)).join("\n").trim();
  return kept || text.trim();
}

/**
 * Thread an email reply into its request: found by the tag in the reply-to
 * address it was sent to, and only from someone in the request's Workspace
 * (the request's own Staff member or an owner), so a stranger can't add to it.
 */
export async function receiveHelpEmail(db: Db, email: InboundEmail, options: { mailer: Mailer; platformOrigin: string; now?: Date; support?: string }) {
  const key = email.to.map((to) => /\+([0-9a-f]{18})@/i.exec(addressOf(to))?.[1]).find(Boolean)?.toLowerCase();
  if (!key) return "unknown" as const;
  const [request] = await db.select({ id: helpRequests.id, workspaceId: helpRequests.workspaceId, staffId: helpRequests.staffId }).from(helpRequests).where(eq(helpRequests.replyKey, key));
  if (!request) return "unknown" as const;
  const [sender] = await db
    .select({ name: staff.name })
    .from(staff)
    .where(and(eq(staff.workspaceId, request.workspaceId), eq(staff.email, addressOf(email.from)), or(request.staffId ? eq(staff.id, request.staffId) : undefined, eq(staff.isOwner, true))));
  if (!sender) {
    log.warn("help.inbound_refused", { helpRequestId: request.id, reason: "sender" });
    return "sender-unknown" as const;
  }
  const body = newPartOf(email.text).slice(0, HELP_MESSAGE_MAX);
  if (body === "") return "empty" as const;
  await addCustomerReply(db, { requestId: request.id, authorName: sender.name, body }, options);
  return "attached" as const;
}
