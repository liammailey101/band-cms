import { and, asc, eq, inArray, isNull } from "drizzle-orm";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { creatorAsks, designSessions, designSteps, type CreatorAskKind } from "../db/schema";
import { CREATOR_ASKS_MAX, type AskAnswered, type AskIdea } from "./design-model";

/**
 * Creator asks (CONTEXT.md, #300): a question or a request for a file the AI
 * site creator puts to the Designer, at most CREATOR_ASKS_MAX in a step or a
 * New Site wizard. The Designer answers, sends a photo, or skips ("Skip, you
 * choose"); the creator carries on either way. This module keeps them;
 * src/ai/design-steps.ts and src/wizard/wizard-asks.ts answer them.
 */

/** Longest question or file request kept, and longest typed answer taken. */
export const ASK_TEXT_MAX = 500;
export const ASK_ANSWER_MAX = 500;
/** At most this many answers to pick from, each this long. */
export const ASK_CHOICES_MAX = 4;
export const ASK_CHOICE_MAX = 80;
/** The media library tag of photos sent to the creator in a step. */
export const ASK_PHOTO_TAG = "design brief";
/** Largest photo a file ask takes. */
export const ASK_FILE_MAX_BYTES = 10 * 1024 * 1024;

/** What the Designer sends back: a typed or picked answer, a photo, or "Skip, you choose". */
export type AskReply = { kind: "answer"; answer: string } | { kind: "file"; file: File } | { kind: "skip" };

export type CreatorAsk = typeof creatorAsks.$inferSelect;

/** The model's asks, tidied and cut to CREATOR_ASKS_MAX: empty ones dropped, long text cut, choices only on questions. */
export function asksFrom(ideas: readonly AskIdea[] | undefined): { kind: CreatorAskKind; text: string; choices: string[] }[] {
  return (ideas ?? [])
    .filter((idea) => (idea.kind === "question" || idea.kind === "file") && idea.text.trim())
    .slice(0, CREATOR_ASKS_MAX)
    .map((idea) => ({
      kind: idea.kind,
      text: idea.text.trim().slice(0, ASK_TEXT_MAX),
      choices:
        idea.kind === "question"
          ? [...new Set((idea.choices ?? []).map((c) => c.trim().slice(0, ASK_CHOICE_MAX)).filter(Boolean))].slice(0, ASK_CHOICES_MAX)
          : [],
    }));
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** Keep the asks of a step or a wizard, numbered 1 and 2. */
export async function storeAsks(tx: Db | Tx, owner: { stepId: string } | { wizardId: string }, asks: ReturnType<typeof asksFrom>) {
  if (asks.length === 0) return;
  await tx.insert(creatorAsks).values(asks.map((ask, i) => ({ ...owner, number: i + 1, ...ask })));
}

export async function asksOfSteps(db: Db | Tx, stepIds: readonly string[]): Promise<CreatorAsk[]> {
  if (stepIds.length === 0) return [];
  return db.select().from(creatorAsks).where(inArray(creatorAsks.stepId, [...stepIds])).orderBy(asc(creatorAsks.number));
}

export async function asksOfWizard(db: Db | Tx, wizardId: string): Promise<CreatorAsk[]> {
  return db.select().from(creatorAsks).where(eq(creatorAsks.wizardId, wizardId)).orderBy(asc(creatorAsks.number));
}

export const isOpen = (ask: Pick<CreatorAsk, "answeredAt">) => ask.answeredAt === null;

/** The asks answered, in words for the creator. */
export function asksInWords(asks: readonly CreatorAsk[]): AskAnswered[] {
  return asks.filter((ask) => !isOpen(ask)).map((ask) => ({ asked: ask.text, answer: ask.skipped ? "Skipped: you choose." : (ask.answer ?? "") }));
}

/** A typed or picked answer, checked: not empty, and within ASK_ANSWER_MAX. */
export function checkedAnswer(answer: string): string {
  const typed = answer.trim();
  if (!typed) throw new WorkspaceError("ask-answer-missing", "answer");
  if (typed.length > ASK_ANSWER_MAX) throw new WorkspaceError("ask-answer-too-long", "answer");
  return typed;
}

/** Record an answer to an open ask, once: a second answer to the same ask (two tabs, say) is refused. */
export async function recordAnswer(
  tx: Db | Tx,
  askId: string,
  values: { answer: string | null; skipped?: boolean; mediaId?: string; wizardPhotoId?: string },
  by: string,
  now = new Date(),
) {
  const [recorded] = await tx
    .update(creatorAsks)
    .set({ ...values, skipped: values.skipped ?? false, answeredBy: by, answeredAt: now })
    .where(and(eq(creatorAsks.id, askId), isNull(creatorAsks.answeredAt)))
    .returning({ id: creatorAsks.id });
  if (!recorded) throw new WorkspaceError("ask-answered");
}

/** What the form sent, as the creator's asks take it. */
export function askReplyFrom(form: FormData): AskReply {
  const how = String(form.get("do") ?? "");
  if (how === "skip") return { kind: "skip" };
  if (how === "file") {
    const file = form.get("file");
    return { kind: "file", file: file instanceof File ? file : new File([], "") };
  }
  const typed = String(form.get("typed") ?? "").trim();
  return { kind: "answer", answer: typed || String(form.get("answer") ?? "") };
}

/** The Site's Creator asks waiting on the Designer (#300), oldest first: for "Waiting on you" on the Look screen. */
export async function openAsksOnSite(db: Db, siteId: string) {
  return db
    .select({ sessionId: designSteps.sessionId, stepNumber: designSteps.number, number: creatorAsks.number, kind: creatorAsks.kind, text: creatorAsks.text })
    .from(creatorAsks)
    .innerJoin(designSteps, eq(creatorAsks.stepId, designSteps.id))
    .innerJoin(designSessions, eq(designSteps.sessionId, designSessions.id))
    .where(and(eq(designSessions.siteId, siteId), eq(designSteps.status, "asking"), isNull(creatorAsks.answeredAt)))
    .orderBy(asc(creatorAsks.createdAt), asc(creatorAsks.number));
}
