import type { DirectionLook } from "../db/schema";
import { STAND_IN, type DesignModel, type DesignModelAnswer, type DirectionsRequest, type MixRequest, type ModelUsage } from "./design-model";
import { RECORDED_DIRECTIONS } from "./recorded-designs";

/** One answer the stand-in gives: what was asked for, or what a model that declined or failed gives. */
export type StandInAnswer<T> = T | { refused: true } | { failed: true };

type Given = { directions?: readonly StandInAnswer<DirectionLook[]>[]; mixes?: readonly StandInAnswer<DirectionLook>[] };

/**
 * A model that answers from recordings and costs nothing (ADR 0010), for
 * tests, CI and local runs without a key. Given answers, it gives them in
 * order (the last again once they run out), for tests; otherwise the
 * recorded directions, and for a mix the first direction the instruction
 * names. Every request it gets is kept.
 */
export function standInDesignModel(given: Given = {}): DesignModel & { requests: { directions: DirectionsRequest[]; mixes: MixRequest[] } } {
  const requests = { directions: [] as DirectionsRequest[], mixes: [] as MixRequest[] };
  return {
    name: STAND_IN,
    requests,
    async directions(request) {
      requests.directions.push(request);
      return answerWith(nth(given.directions, requests.directions.length) ?? recordedFor(request.brief), request.brief, (looks) => looks.map((l) => l.css).join("").length);
    },
    async mix(request) {
      requests.mixes.push(request);
      return answerWith(nth(given.mixes, requests.mixes.length) ?? recordedMix(request), request.instruction, (look) => look.css.length);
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

function recordedFor(brief: string) {
  const words = brief.toLowerCase();
  const first = RECORDED_DIRECTIONS.findIndex((r) => words.includes(r.when));
  const ordered = first > 0 ? [RECORDED_DIRECTIONS[first], ...RECORDED_DIRECTIONS.filter((_, i) => i !== first)] : RECORDED_DIRECTIONS;
  return ordered.map((r) => r.design);
}

function recordedMix(request: MixRequest): DirectionLook {
  const named = request.offered.find((look) => request.instruction.includes(String(look.number))) ?? request.offered[0];
  return { templateId: named.templateId, css: named.css, summary: `A mix of the directions offered: ${request.instruction}` };
}
