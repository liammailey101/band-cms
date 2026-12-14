import type { DirectionLook } from "../db/schema";
import { STAND_IN, type DesignModel, type DesignModelAnswer, type DirectionsRequest, type MixRequest, type ModelUsage, type RefineRequest, type StepAnswer } from "./design-model";
import { pictureFieldOf } from "./placed-images";
import { RECORDED_DIRECTIONS } from "./recorded-designs";
import { findBaseTemplate } from "../templates/base-templates";

/** One answer the stand-in gives: what was asked for, or what a model that declined or failed gives. */
export type StandInAnswer<T> = T | { refused: true } | { failed: true };

type Given = { directions?: readonly StandInAnswer<DirectionLook[]>[]; mixes?: readonly StandInAnswer<DirectionLook>[]; steps?: readonly StandInAnswer<StepAnswer>[] };

/**
 * A model that answers from recordings and costs nothing (ADR 0010), for
 * tests, CI and local runs without a key. Given answers, it gives them in
 * order (the last again once they run out), for tests; otherwise the
 * recorded directions, and for a mix the first direction the instruction
 * names; for a refining step, the CSS with the suggestion added as a comment
 * and the page background a shade darker, so a step visibly changes the
 * preview. Every request it gets is kept.
 */
export function standInDesignModel(given: Given = {}): DesignModel & { requests: { directions: DirectionsRequest[]; mixes: MixRequest[]; steps: RefineRequest[] } } {
  const requests = { directions: [] as DirectionsRequest[], mixes: [] as MixRequest[], steps: [] as RefineRequest[] };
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
  return { reply: `Stand-in step: noted "${said}" in the CSS and darkened the page a touch.`, css, componentChanges: [], newsDrafts, profileProposal };
}
