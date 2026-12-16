import type { DirectionLook } from "../db/schema";
import { STAND_IN, type AskIdea, type DesignModel, type DesignModelAnswer, type DirectionsRequest, type MixRequest, type ModelUsage, type QuestionsAnswer, type QuestionsRequest, type RefineRequest, type StepAnswer, type WireframeLook, type WizardDirectionsAnswer, type WizardDirectionsRequest, type WizardMixRequest } from "./design-model";
import { CORE_TOPICS, DEFAULT_QUESTIONS, type CoreTopic } from "../wizard/question-topics";
import { pictureFieldOf } from "./placed-images";
import { RECORDED_DIRECTIONS } from "./recorded-designs";
import { findBaseTemplate } from "../templates/base-templates";

/** One answer the stand-in gives: what was asked for, or what a model that declined or failed gives. */
export type StandInAnswer<T> = T | { refused: true } | { failed: true };

type Given = {
  directions?: readonly StandInAnswer<DirectionLook[]>[];
  mixes?: readonly StandInAnswer<DirectionLook>[];
  steps?: readonly StandInAnswer<StepAnswer>[];
  questions?: readonly StandInAnswer<QuestionsAnswer>[];
  /** A list of looks is the directions, with no asks. */
  wizardDirections?: readonly StandInAnswer<WireframeLook[] | WizardDirectionsAnswer>[];
  wizardMixes?: readonly StandInAnswer<WireframeLook>[];
};

/**
 * A model that answers from recordings and costs nothing (ADR 0010), for
 * tests, CI and local runs without a key. Given answers, it gives them in
 * order (the last again once they run out), for tests; otherwise the
 * recorded directions, and for a mix the first direction the instruction
 * names; for a refining step, the CSS with the suggestion added as a comment
 * and the page background a shade darker, so a step visibly changes the
 * preview. Every request it gets is kept.
 */
export function standInDesignModel(
  given: Given = {},
): DesignModel & {
  requests: { directions: DirectionsRequest[]; mixes: MixRequest[]; steps: RefineRequest[]; questions: QuestionsRequest[]; wizardDirections: WizardDirectionsRequest[]; wizardMixes: WizardMixRequest[] };
} {
  const requests = {
    directions: [] as DirectionsRequest[],
    mixes: [] as MixRequest[],
    steps: [] as RefineRequest[],
    questions: [] as QuestionsRequest[],
    wizardDirections: [] as WizardDirectionsRequest[],
    wizardMixes: [] as WizardMixRequest[],
  };
  return {
    name: STAND_IN,
    requests,
    async directions(request) {
      requests.directions.push(request);
      return answerWith(nth(given.directions, requests.directions.length) ?? recordedFor(request), request.brief, (looks) => looks.map((l) => l.css).join("").length);
    },
    async mix(request) {
      requests.mixes.push(request);
      return answerWith(nth(given.mixes, requests.mixes.length) ?? recordedMix(request), request.instruction, (look) => look.css.length);
    },
    async refine(request) {
      requests.steps.push(request);
      return answerWith(nth(given.steps, requests.steps.length) ?? recordedStep(request), request.suggestion, (step) => step.css.length);
    },
    async questions(request) {
      requests.questions.push(request);
      return answerWith(nth(given.questions, requests.questions.length) ?? recordedQuestions(request), request.brief, (answer) => answer.questions.length);
    },
    async wizardDirections(request) {
      requests.wizardDirections.push(request);
      const chosen = nth(given.wizardDirections, requests.wizardDirections.length) ?? recordedWizardDirections(request);
      const answer = Array.isArray(chosen) ? { directions: chosen } : chosen;
      return answerWith(answer, request.brief, (given) => given.directions.map((l) => l.css).join("").length);
    },
    async wizardMix(request) {
      requests.wizardMixes.push(request);
      return answerWith(nth(given.wizardMixes, requests.wizardMixes.length) ?? recordedWizardMix(request), request.instruction, (look) => look.css.length);
    },
  };
}

function nth<T>(answers: readonly T[] | undefined, count: number) {
  return answers ? answers[Math.min(count, answers.length) - 1] : undefined;
}

function answerWith<T>(given: StandInAnswer<T>, asked: string, size: (answer: T) => number): DesignModelAnswer<T> {
  const usage: ModelUsage = { model: STAND_IN, inputTokens: asked.length, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
  if (typeof given === "object" && given !== null && "failed" in given) return { ok: false, reason: "failed", usage };
  if (typeof given === "object" && given !== null && "refused" in given) return { ok: false, reason: "refused", usage };
  const answer = given as T;
  return { ok: true, answer, usage: { ...usage, outputTokens: size(answer) } };
}

function recordedFor(request: DirectionsRequest) {
  const words = request.brief.toLowerCase();
  const first = RECORDED_DIRECTIONS.findIndex((r) => words.includes(r.when));
  const ordered = first > 0 ? [RECORDED_DIRECTIONS[first], ...RECORDED_DIRECTIONS.filter((_, i) => i !== first)] : RECORDED_DIRECTIONS;
  // A brief image ticked "use on the Site" goes in the first picture setting each template has.
  const usable = request.images.find((image) => image.mediaId)?.mediaId;
  return ordered.map(({ design }) => {
    const page = usable ? findBaseTemplate(design.templateId)?.pages.find((p) => p.components.some((c) => pictureFieldOf(c.type))) : undefined;
    return page && usable ? { ...design, placements: [{ mediaId: usable, path: page.path }] } : design;
  });
}

function recordedMix(request: MixRequest): DirectionLook {
  const named = request.offered.find((look) => request.instruction.includes(String(look.number))) ?? request.offered[0];
  return { templateId: named.templateId, css: named.css, summary: `A mix of the directions offered: ${request.instruction}` };
}

function recordedStep(request: RefineRequest): StepAnswer {
  const said = request.suggestion.replace(/\*\//g, "* /").replace(/\s+/g, " ").slice(0, 200);
  // "low contrast" asks for text that fails the accessibility check (#213), fixed when sent back; "stubborn" keeps it.
  const faint = /low contrast/i.test(said) && (!request.retry || /stubborn/i.test(said)) ? `\nbody, body * { color: #c8c8c8 !important; background: #fff !important; }` : "";
  const css = `${request.site.customCss}\n\n/* Stand-in step ${request.earlier.length + 1}: ${said} */\nbody { filter: brightness(0.97); }${faint}`;
  // "news" writes a News post and "bio" proposes a short bio (#214), as a Designer asking for words would get.
  const newsDrafts = /\bnews\b/i.test(said)
    ? [{ title: `Stand-in news: ${said}`.slice(0, 120), summary: "A sample post the stand-in wrote.", body: "The first paragraph of a sample post.\n\nThe second paragraph." }]
    : [];
  const profileProposal = /\bbio\b/i.test(said) ? { shortBio: `Stand-in bio: ${said}`.slice(0, 500), longBio: null, genre: null } : null;
  // "ask me" puts a question to the Designer and "ask for a photo" asks for a banner photo (#300), before changing anything.
  const asks: AskIdea[] = [
    ...(/ask me/i.test(said) ? [{ kind: "question" as const, text: "Should the header feel calm or loud?", choices: ["Calm", "Loud"] }] : []),
    ...(/ask for a photo/i.test(said) ? [{ kind: "file" as const, text: "A wide landscape band photo, at least 2,000 pixels across, for the home banner." }] : []),
  ];
  if (request.mayAsk && asks.length > 0) return { reply: "Stand-in step: I need something from you first.", css: request.site.customCss, componentChanges: [], asks };
  const answered = request.answers.length ? `\n/* Answers: ${request.answers.map((a) => a.answer.replace(/\*\//g, "* /").slice(0, 120)).join(" | ")} */` : "";
  return { reply: `Stand-in step: noted "${said}" in the CSS and darkened the page a touch.`, css: css + answered, componentChanges: [], newsDrafts, profileProposal };
}

/** Words in a brief that answer a core topic, for the stand-in's questions. */
const ANSWERED_BY: Record<CoreTopic, RegExp> = {
  "light-dark": /\b(dark|light|black background|white background)\b/i,
  loudness: /\b(loud|quiet|calm|bold|minimal)\b/i,
  type: /\b(font|lettering|typeface|serif)\b/i,
  colours: /\b(colou?rs?|palette)\b/i,
};

/** The plain core questions the brief leaves open, and one extra of the stand-in's own. */
function recordedQuestions(request: QuestionsRequest): QuestionsAnswer {
  const answeredByBrief = CORE_TOPICS.map((t) => t.id).filter((topic) => ANSWERED_BY[topic].test(request.brief));
  const asked = CORE_TOPICS.map((t) => t.id)
    .filter((topic) => !answeredByBrief.includes(topic))
    .map((topic) => DEFAULT_QUESTIONS[topic]);
  const extra = {
    topic: "extra",
    question: `How much should photos of ${request.artistName} lead the design?`,
    answers: [
      { label: "Big photos everywhere", picture: { kind: "none" as const, colours: [], font: "" } },
      { label: "A few, with words leading", picture: { kind: "none" as const, colours: [], font: "" } },
    ],
  };
  return { answeredByBrief, questions: [...asked, extra] };
}

/**
 * Wizard directions from the recorded looks (#295): the one whose word the
 * brief mentions first leads; each takes the next Site wireframe and the
 * next Page wireframe of every kind, so the three differ in structure too.
 * A later set starts further along, so it differs from the first. Matching
 * the Artist's own site gives one.
 */
function recordedWizardDirections(request: WizardDirectionsRequest): WizardDirectionsAnswer {
  // "ask for a photo" in the brief asks for a banner photo first (#300).
  if (request.mayAsk && /ask for a photo/i.test(request.brief)) return { directions: [], asks: [{ kind: "file", text: "A wide landscape band photo, at least 2,000 pixels across, for the home banner." }] };
  const words = request.brief.toLowerCase();
  const first = Math.max(0, RECORDED_DIRECTIONS.findIndex((r) => words.includes(r.when)));
  const offset = request.earlier.length;
  const directions = Array.from({ length: request.count }, (_, i) => {
    const n = offset + i;
    const { when, design } = RECORDED_DIRECTIONS[(first + n) % RECORDED_DIRECTIONS.length];
    const pick = <T>(list: readonly T[]) => list[n % list.length];
    return {
      name: request.matchOwnSite ? "Your own site" : `Stand-in ${when}`,
      why: request.matchOwnSite ? "Close to the Artist's own site, as the Designer asked." : design.summary,
      siteWireframe: pick(request.siteWireframes).id,
      pages: request.pageKinds.map((k) => ({ kind: k.kind, wireframe: pick(k.wireframes).id })),
      css: design.css,
    };
  });
  return { directions };
}

function recordedWizardMix(request: WizardMixRequest): WireframeLook {
  const named = request.offered.find((look) => request.instruction.includes(String(look.number))) ?? request.offered[0];
  const { number: _number, ...look } = named;
  return { ...look, name: "Stand-in mix", why: `A mix of the directions offered: ${request.instruction}` };
}
