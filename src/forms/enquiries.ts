import { createHash, randomUUID } from "node:crypto";
import { searchWhere } from "../db/like";
import type { ListFilter } from "../admin/lists/list-filter";
import { countRows, fetchPage, limited, type PageRequest } from "@/db/paging";
import { and, asc, desc, eq, gt, isNotNull, lt, sql } from "drizzle-orm";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { artists, componentInstances, enquiries, enquiryAttempts, pages, sites, workspaces, type EnquiryAnswer } from "../db/schema";
import type { Mailer } from "../email/mailer";
import { isEmailAddress } from "../fans/fan-sign-in";
import { log } from "../observability/log";
import { keyedHash, signValue, verifySignedValue } from "../security/secrets";
import { answerName, answerProblem, enquiryFormSchema, askedQuestions, parseEnquiryFields, replyEmailIndex, takesEnquiries, type EnquiryField } from "./enquiry-fields";
import { countAction } from "../analytics/count-action";

/**
 * Enquiries (CONTEXT.md: Enquiry): what visitors send with an enquiry form
 * Component. Each is kept for the Artist's owners and Editors and emailed to
 * the address the form's settings name, which is read from the live
 * Component, never from what was posted. Spam is turned away by a box only
 * bots fill in, a signed time the form was shown (bots post at once, or
 * replay old forms) and a cap on enquiries per sender. Logs never hold what
 * visitors wrote, their address or their IP address.
 */

/** The Component type whose enquiries this takes. */
export const ENQUIRY_FORM_TYPE = "enquiry-form";

/** What sending came to, as the form tells the visitor. */
export const ENQUIRY_OUTCOMES = ["sent", "invalid", "limited", "expired"] as const;
export type EnquiryOutcome = (typeof ENQUIRY_OUTCOMES)[number];

/** Form names the posted values travel under. */
export const ENQUIRY_FORM_NAMES = { form: "form", started: "started", email: "email", leaveEmpty: "bc_leave_empty", returnPath: "returnPath" } as const;

/** People take longer than this to fill a form in; bots don't. */
export const FASTEST_HUMAN_MS = 3000;
/** A form left open longer than this must be loaded again. */
export const FORM_LIFETIME_MS = 24 * 60 * 60 * 1000;
/** Enquiries one sender may make to one Site in ten minutes. */
export const ENQUIRIES_PER_SENDER = 5;
const SENDER_WINDOW_MS = 10 * 60 * 1000;

const TOKEN_PURPOSE = "enquiry-form-started";

/** A short fingerprint of a form's questions, so answers to an older version of them are never filed under the new ones. */
function questionsKey(questions: EnquiryField[]) {
  return createHash("sha256").update(JSON.stringify(questions)).digest("base64url").slice(0, 16);
}

/**
 * The signed moment a form was shown, with which form and which version of
 * its questions, sent back with it: a post that comes too fast or a day
 * later, or answers questions that have since changed, shows.
 */
export function enquiryStartedToken(componentId: string, questions: EnquiryField[], now: Date) {
  return signValue(TOKEN_PURPOSE, `${componentId}:${questionsKey(questions)}:${now.getTime()}`);
}

type SubmitInput = {
  site: { id: string; artistId: string };
  /** What was posted. */
  form: FormData;
  /** Who sent it, as the request says (an IP address); only its keyed hash is kept, a day. */
  sender: string;
  /** "https://admin.bandcms.com", for the link in the email. */
  adminOrigin: string;
  now?: Date;
};

export type SubmitResult = { outcome: EnquiryOutcome; componentId: string | null };

/** A posted answer, trimmed, with each line break as one character (browsers send them as two). */
const text = (form: FormData, name: string) => {
  const value = form.get(name);
  return typeof value === "string" ? value.replace(/\r\n?/g, "\n").trim() : "";
};

/** Take an enquiry from an enquiry form on this Site: check it, keep it, and email it when the form has an address. */
export async function submitEnquiry(db: Db, mailer: Mailer, input: SubmitInput): Promise<SubmitResult> {
  const { site, form } = input;
  const now = input.now ?? new Date();
  const posted = text(form, ENQUIRY_FORM_NAMES.form);
  const componentId = isUuid(posted) ? posted : null;
  const logged = { siteId: site.id, artistId: site.artistId, componentId };
  // Bots are told it went, so they don't learn to get past.
  const ignore = (reason: string): SubmitResult => {
    log.info("enquiry.ignored", { ...logged, reason });
    return { outcome: "sent", componentId };
  };

  if (text(form, ENQUIRY_FORM_NAMES.leaveEmpty) !== "") return ignore("honeypot");
  const started = verifySignedValue(TOKEN_PURPOSE, text(form, ENQUIRY_FORM_NAMES.started));
  const [tokenComponent, tokenQuestions, at] = started?.split(":") ?? [];
  if (!componentId || tokenComponent !== componentId || !/^\d+$/.test(at ?? "")) return ignore("token");
  const age = now.getTime() - Number(at);
  if (age < FASTEST_HUMAN_MS) return ignore("too-fast");
  if (age > FORM_LIFETIME_MS) {
    log.info("enquiry.refused", { ...logged, reason: "form-expired" });
    return { outcome: "expired", componentId };
  }

  const found = await liveForm(db, site.id, componentId);
  if (!found) {
    // The form was taken off the Page (or its Page unpublished) since the visitor opened it.
    log.info("enquiry.refused", { ...logged, reason: "form-changed" });
    return { outcome: "expired", componentId };
  }
  const { settings, questions } = found;
  if (tokenQuestions !== questionsKey(questions)) {
    // The Designer changed the questions since the visitor opened the form: its answers would land under the wrong ones.
    log.info("enquiry.refused", { ...logged, reason: "questions-changed" });
    return { outcome: "expired", componentId };
  }

  const given = questions.map((_, index) => text(form, answerName(index)));
  // The visitor's email: where the form asks for it, else its own box first.
  const replyAt = replyEmailIndex(questions);
  const replyTo = replyAt === -1 ? text(form, ENQUIRY_FORM_NAMES.email) : given[replyAt];
  const answers: EnquiryAnswer[] = [];
  const problems: string[] = [];
  if (!isEmailAddress(replyTo)) problems.push("email");
  const asked = askedQuestions(questions, given);
  questions.forEach((question, index) => {
    // A question asked only for other answers to a choice is neither needed nor kept.
    if (!asked[index]) return;
    const value = given[index];
    const problem = answerProblem(question, value);
    if (problem) problems.push(`${index}:${problem}`);
    if (index !== replyAt) answers.push({ label: question.label, value });
  });
  if (problems.length > 0) {
    // Browsers check these before sending, so this is rare: which questions only, never the answers.
    log.info("enquiry.refused", { ...logged, reason: "invalid", problems });
    return { outcome: "invalid", componentId };
  }

  // Counted only for enquiries that would be sent, so a visitor fixing a mistake isn't locked out.
  if (!(await takeAttempt(db, site.id, keyedHash("enquiry-sender", input.sender), now))) {
    log.info("enquiry.refused", { ...logged, reason: "limited" });
    return { outcome: "limited", componentId };
  }

  const [names] = await db
    .select({ artistName: artists.name, siteName: sites.name, workspaceSlug: workspaces.slug })
    .from(sites)
    .innerJoin(artists, eq(artists.id, sites.artistId))
    .innerJoin(workspaces, eq(workspaces.id, artists.workspaceId))
    .where(eq(sites.id, site.id));
  const id = randomUUID();
  // Kept before it is emailed, so a failed email loses nothing: Staff still see it in the admin.
  // A form with no address keeps its enquiries in the admin only.
  await db.insert(enquiries).values({
    id,
    artistId: site.artistId,
    siteId: site.id,
    formName: settings.formName,
    sentTo: settings.sendTo,
    replyTo,
    answers,
    emailStatus: settings.sendTo ? "failed" : "not emailed",
    createdAt: now,
  });
  await countAction(db, site.id, "enquiry", now);
  if (!settings.sendTo) {
    log.info("enquiry.received", { ...logged, enquiryId: id, delivery: "not emailed", answers: answers.length });
    return { outcome: "sent", componentId };
  }
  let emailStatus: "sent" | "failed" = "failed";
  try {
    await mailer.send({
      kind: "enquiry",
      to: settings.sendTo,
      replyTo,
      artistName: names.artistName,
      siteName: names.siteName,
      formName: settings.formName,
      answers,
      link: `${input.adminOrigin}/${names.workspaceSlug}/artists/${site.artistId}/enquiries/${id}`,
    });
    emailStatus = "sent";
    await db.update(enquiries).set({ emailStatus }).where(eq(enquiries.id, id));
  } catch (error) {
    log.error("enquiry.email_failed", error, { ...logged, enquiryId: id });
  }
  log.info("enquiry.received", { ...logged, enquiryId: id, delivery: emailStatus, answers: answers.length });
  return { outcome: "sent", componentId };
}

/** The live enquiry form with this id on this Site, with its settings and questions; null if it is gone or not set up. */
async function liveForm(db: Db, siteId: string, componentId: string) {
  const [row] = await db
    .select({ props: componentInstances.props })
    .from(componentInstances)
    .innerJoin(pages, eq(pages.id, componentInstances.pageId))
    .where(and(eq(componentInstances.id, componentId), eq(componentInstances.type, ENQUIRY_FORM_TYPE), eq(pages.siteId, siteId), isNotNull(pages.publishedAt)));
  const parsed = row ? enquiryFormSchema.safeParse(row.props) : null;
  const questions = parsed?.success ? parseEnquiryFields(parsed.data.fields) : null;
  if (!parsed?.success || !questions || !takesEnquiries(parsed.data)) return null;
  return { settings: parsed.data, questions };
}

/** Count an enquiry from this sender to this Site; false once they have had their share for now. */
async function takeAttempt(db: Db, siteId: string, senderHash: string, now: Date) {
  return db.transaction(async (tx) => {
    // One at a time per sender, so parallel posts can't all slip under the cap.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`enquiry:${siteId}:${senderHash}`}))`);
    await tx.delete(enquiryAttempts).where(lt(enquiryAttempts.createdAt, new Date(now.getTime() - 24 * 60 * 60 * 1000)));
    const [{ count }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(enquiryAttempts)
      .where(and(eq(enquiryAttempts.siteId, siteId), eq(enquiryAttempts.senderHash, senderHash), gt(enquiryAttempts.createdAt, new Date(now.getTime() - SENDER_WINDOW_MS))));
    if (count >= ENQUIRIES_PER_SENDER) return false;
    await tx.insert(enquiryAttempts).values({ siteId, senderHash, createdAt: now });
    return true;
  });
}

/** The Artist's enquiries, newest first, with the Site each came from. For owners and Editors. */
export async function listEnquiries(db: Db, actor: Actor, artistId: string, options: { filter?: ListFilter; page?: PageRequest } = {}) {
  await requireOnArtist(db, actor, artistId, "view-enquiries");
  const { filter = {}, page } = options;
  const [artist] = await db.select({ id: artists.id, name: artists.name }).from(artists).where(eq(artists.id, artistId));
  const where = and(
    eq(enquiries.artistId, artistId),
    searchWhere(filter.q, enquiries.replyTo, enquiries.formName),
    filter.email ? sql`${enquiries.emailStatus}::text = ${filter.email}` : undefined,
  );
  const order = filter.sort === "oldest" ? [asc(enquiries.createdAt), asc(enquiries.id)] : [desc(enquiries.createdAt), asc(enquiries.id)];
  const found = await fetchPage(page, () => countRows(db, enquiries, where), (limit, offset) =>
    limited(
      db
        .select({
          id: enquiries.id,
          formName: enquiries.formName,
          replyTo: enquiries.replyTo,
          emailStatus: enquiries.emailStatus,
          createdAt: enquiries.createdAt,
          siteName: sites.name,
        })
        .from(enquiries)
        .innerJoin(sites, eq(sites.id, enquiries.siteId))
        .where(where)
        .orderBy(...order)
        .$dynamic(),
      limit,
      offset,
    ),
  );
  return { artist, enquiries: found };
}

/** One of the Artist's enquiries, with the Site it came from. */
export async function findEnquiry(db: Db, actor: Actor, artistId: string, enquiryId: string) {
  await requireOnArtist(db, actor, artistId, "view-enquiries");
  if (!isUuid(enquiryId)) throw new WorkspaceError("enquiry-not-found");
  const [found] = await db
    .select({ enquiry: enquiries, siteName: sites.name })
    .from(enquiries)
    .innerJoin(sites, eq(sites.id, enquiries.siteId))
    .where(and(eq(enquiries.id, enquiryId), eq(enquiries.artistId, artistId)));
  if (!found) throw new WorkspaceError("enquiry-not-found");
  return { ...found.enquiry, siteName: found.siteName };
}

/** Delete one of the Artist's enquiries for good. */
export async function deleteEnquiry(db: Db, actor: Actor, artistId: string, enquiryId: string) {
  await requireOnArtist(db, actor, artistId, "view-enquiries");
  if (!isUuid(enquiryId)) throw new WorkspaceError("enquiry-not-found");
  const deleted = await db
    .delete(enquiries)
    .where(and(eq(enquiries.id, enquiryId), eq(enquiries.artistId, artistId)))
    .returning({ id: enquiries.id });
  if (deleted.length === 0) throw new WorkspaceError("enquiry-not-found");
  log.info("enquiry.deleted", { artistId, enquiryId, staffId: actor.id });
}
