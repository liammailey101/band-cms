import { createHash } from "node:crypto";
import { and, eq, sql } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import { costEstimateUsd, type DesignModel, type ModelQuestionPicture, type QuestionsAnswer } from "../ai/design-model";
import type { Db } from "../db/client";
import { artists, siteWizardLinks, siteWizards, type DesignQuestion, type QuestionPicture } from "../db/schema";
import { mediaStorage, type MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import { FONT_LIBRARY } from "../themes/fonts";
import { wizardInspiration, wizardInspirationForModel } from "./inspiration";
import { CORE_TOPICS, DEFAULT_QUESTIONS, isCoreTopic, type CoreTopic } from "./question-topics";
import { SITE_FEATURES, SITE_PURPOSES } from "./site-features";
import { requireWizard, saveAnswers } from "./site-wizards";

/**
 * The New Site wizard's design questions (#294, grill Q13). The AI site
 * creator covers the core topics (light or dark, how loud, lettering,
 * colours) with answers tailored to the brief, leaving out any the brief
 * already answers, and may add up to three of its own. Every answer has a
 * text label, most a picture; "Not sure, you choose" is always offered.
 * When one of the sites is the Artist's own, to match, there are no
 * questions: the look comes from that site.
 */

export const EXTRA_QUESTIONS_MAX = 3;
/** Model calls per wizard: questions are asked again only when the answers they came from change. */
export const QUESTION_RUNS_MAX = 5;
export const YOU_CHOOSE = "you-choose";
const ANSWERS_MAX = 4;
const LABEL_MAX_LENGTH = 80;
const QUESTION_MAX_LENGTH = 200;

/** Fonts a type answer may show: the library's downloaded fonts, by family name. */
const QUESTION_FONTS = FONT_LIBRARY.filter((font) => !font.installed);

function checkedPicture(picture: ModelQuestionPicture): QuestionPicture | null {
  if (picture.kind === "palette") {
    const colours = picture.colours.filter((c) => /^#[0-9a-f]{6}$/i.test(c)).slice(0, 5);
    return colours.length >= 2 ? { kind: "palette", colours: colours.map((c) => c.toLowerCase()) } : null;
  }
  if (picture.kind === "type") {
    const font = QUESTION_FONTS.find((f) => f.family.toLowerCase() === picture.font.trim().toLowerCase());
    return font ? { kind: "type", font: font.id } : null;
  }
  return null;
}

/** A question as the model gave it, if usable: some text, and at least two answers with labels. */
function checkedQuestion(id: string, raw: QuestionsAnswer["questions"][number]): DesignQuestion | null {
  const question = raw.question.trim();
  const answers = raw.answers
    .map((a) => ({ label: a.label.trim(), picture: checkedPicture(a.picture) }))
    .filter((a) => a.label && a.label.length <= LABEL_MAX_LENGTH)
    .slice(0, ANSWERS_MAX);
  if (!question || question.length > QUESTION_MAX_LENGTH || answers.length < 2) return null;
  return { id, topic: isCoreTopic(raw.topic) ? raw.topic : "extra", question, answers };
}

/**
 * The questions to ask from the model's answer: every core topic the brief
 * leaves open (the plain question where the model's can't be used), then
 * at most three of its own.
 */
export function checkedQuestions(answer: QuestionsAnswer): { questions: DesignQuestion[]; skipped: CoreTopic[] } {
  const skipped = CORE_TOPICS.map((t) => t.id).filter((topic) => answer.answeredByBrief.includes(topic));
  const core = CORE_TOPICS.map((t) => t.id)
    .filter((topic) => !skipped.includes(topic))
    .map((topic) => {
      const given = answer.questions.find((q) => q.topic === topic);
      return (given && checkedQuestion(topic, given)) ?? checkedQuestion(topic, DEFAULT_QUESTIONS[topic])!;
    });
  const extras = answer.questions
    .filter((q) => !isCoreTopic(q.topic))
    .map((q, i) => checkedQuestion(`extra-${i + 1}`, { ...q, topic: "extra" }))
    .filter((q) => q !== null)
    .slice(0, EXTRA_QUESTIONS_MAX)
    .map((q, i) => ({ ...q, id: `extra-${i + 1}` }));
  return { questions: [...core, ...extras], skipped };
}

type WizardRow = typeof siteWizards.$inferSelect;

/** What the questions depend on: when any of it changes, they can be asked again. */
async function questionsFingerprint(db: Db, row: WizardRow) {
  const { images, links } = await wizardInspiration(db, row.id);
  const basis = JSON.stringify([
    row.artistId,
    row.newArtistName,
    row.genre,
    row.purpose,
    row.features,
    row.brief,
    images.map((i) => [i.id, i.note, i.tags]),
    links.map((l) => [l.id, l.note, l.tags, l.status]),
  ]);
  return createHash("sha256").update(basis).digest("hex");
}

async function hasOwnSite(db: Db, wizardId: string) {
  const [own] = await db
    .select({ id: siteWizardLinks.id })
    .from(siteWizardLinks)
    .where(and(eq(siteWizardLinks.wizardId, wizardId), eq(siteWizardLinks.ownSite, true)));
  return Boolean(own);
}

/** Ask the AI site creator for this wizard's design questions, replacing any asked before (answers to questions kept by id stay). */
export async function askDesignQuestions(db: Db, actor: Actor, wizardId: string, model: DesignModel | null, storage: MediaStorage = mediaStorage()) {
  const row = await requireWizard(db, actor, wizardId);
  if (!model) throw new WorkspaceError("ai-not-set-up");
  if (await hasOwnSite(db, wizardId)) throw new WorkspaceError("wizard-questions-own-site");
  if (!row.purpose) throw new WorkspaceError("wizard-step-missing", "purpose");
  // Worked out before the call, from what the model is about to be given.
  const fingerprint = await questionsFingerprint(db, row);
  if (row.questions && row.questionsFor === fingerprint) throw new WorkspaceError("wizard-questions-current");
  // Counted before the call, so a failing model can't be asked without end.
  const [counted] = await db
    .update(siteWizards)
    .set({ questionRuns: sql`${siteWizards.questionRuns} + 1` })
    .where(and(eq(siteWizards.id, wizardId), sql`${siteWizards.questionRuns} < ${QUESTION_RUNS_MAX}`))
    .returning({ runs: siteWizards.questionRuns });
  if (!counted) throw new WorkspaceError("wizard-questions-limit");

  const { images, references } = await wizardInspirationForModel(db, wizardId, storage);
  const [artist] = row.artistId ? await db.select({ name: artists.name }).from(artists).where(eq(artists.id, row.artistId)) : [];
  const features = row.features ?? [];
  const answer = await model.questions({
    artistName: artist?.name ?? row.newArtistName ?? "",
    genre: row.genre,
    purpose: SITE_PURPOSES.find((p) => p.id === row.purpose)?.label ?? row.purpose,
    features: SITE_FEATURES.filter((f) => features.includes(f.id)).map((f) => f.label),
    brief: row.brief,
    images,
    references,
    fonts: QUESTION_FONTS.map((f) => f.family),
  });
  log.info("wizard.questions_asked", {
    wizardId,
    model: model.name,
    ok: answer.ok,
    run: counted.runs,
    ...(answer.usage ? { inputTokens: answer.usage.inputTokens, outputTokens: answer.usage.outputTokens, costUsd: costEstimateUsd(answer.usage) } : {}),
  });
  if (!answer.ok) throw new WorkspaceError(answer.reason === "refused" ? "wizard-questions-refused" : "wizard-questions-failed");

  const { questions, skipped } = checkedQuestions(answer.answer);
  await saveAnswers(db, wizardId, { questions, questionsSkipped: skipped, questionsFor: fingerprint, questionAnswers: carriedOver(row, questions) });
}

/**
 * Answers kept when questions are asked again: only for a question asked
 * the same way, and only an answer worded the same (found by its words, as
 * the answers may come back in another order).
 */
function carriedOver(row: Pick<WizardRow, "questions" | "questionAnswers">, questions: DesignQuestion[]) {
  const kept: Record<string, number | typeof YOU_CHOOSE> = {};
  for (const [id, value] of Object.entries(row.questionAnswers)) {
    const now = questions.find((q) => q.id === id);
    const before = row.questions?.find((q) => q.id === id);
    if (!now || !before || now.question !== before.question) continue;
    if (value === YOU_CHOOSE) {
      kept[id] = YOU_CHOOSE;
      continue;
    }
    const index = now.answers.findIndex((a) => a.label === before.answers[value]?.label);
    if (index >= 0) kept[id] = index;
  }
  return kept;
}

/** Save the Designer's answers: each question's chosen answer, or "you choose" (also for any left unanswered). */
export async function saveQuestionAnswers(db: Db, actor: Actor, wizardId: string, sent: Record<string, string>) {
  const row = await requireWizard(db, actor, wizardId);
  if (!row.questions) throw new WorkspaceError("wizard-questions-not-asked");
  const answers: Record<string, number | typeof YOU_CHOOSE> = {};
  for (const question of row.questions) {
    const value = sent[question.id] ?? YOU_CHOOSE;
    if (value === YOU_CHOOSE) {
      answers[question.id] = YOU_CHOOSE;
      continue;
    }
    const index = Number(value);
    if (!Number.isInteger(index) || index < 0 || index >= question.answers.length) throw new WorkspaceError("wizard-answer-unknown", question.id);
    answers[question.id] = index;
  }
  await saveAnswers(db, wizardId, { questionAnswers: answers });
}

/** What the questions step shows. */
export async function questionsFor(db: Db, actor: Actor, wizardId: string) {
  const row = await requireWizard(db, actor, wizardId);
  return {
    ownSite: await hasOwnSite(db, wizardId),
    questions: row.questions,
    skipped: row.questionsSkipped.filter(isCoreTopic),
    answers: row.questionAnswers,
    /** The answers the questions came from have changed since. */
    stale: row.questions !== null && row.questionsFor !== (await questionsFingerprint(db, row)),
    runsLeft: QUESTION_RUNS_MAX - row.questionRuns,
  };
}

/**
 * The Designer's answers in words, for the design request (#295): "Should the
 * Site be light or dark? Dark: ...". None when matching the Artist's own site,
 * even if questions were answered before it was marked.
 */
export function designAnswersInWords(row: Pick<WizardRow, "questions" | "questionAnswers">, matchingOwnSite: boolean): string[] {
  if (matchingOwnSite) return [];
  return (row.questions ?? []).map((question) => {
    const chosen = row.questionAnswers[question.id];
    const answer = typeof chosen === "number" ? question.answers[chosen]?.label : undefined;
    return `${question.question} ${answer ?? "Not sure: you choose."}`;
  });
}
