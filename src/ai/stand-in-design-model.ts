import type { FirstDesign } from "../db/schema";
import { STAND_IN, type DesignModel, type DesignModelAnswer, type FirstDesignRequest, type ModelUsage } from "./design-model";
import { RECORDED_FIRST_DESIGNS } from "./recorded-designs";

/** One answer the stand-in gives: a design, or what a model that declined or failed gives. */
export type StandInAnswer = FirstDesign | { refused: true } | { failed: true };

/**
 * A model that answers from recordings and costs nothing (ADR 0010), for
 * tests, CI and local runs without a key. Given `answers`, it gives them in
 * order (the last again once they run out), for tests; otherwise a recorded
 * design chosen by the brief's words. Every request it gets is kept in `requests`.
 */
export function standInDesignModel(answers?: readonly StandInAnswer[]): DesignModel & { requests: FirstDesignRequest[] } {
  const requests: FirstDesignRequest[] = [];
  return {
    name: STAND_IN,
    requests,
    async firstDesign(request): Promise<DesignModelAnswer<FirstDesign>> {
      requests.push(request);
      const given = answers ? answers[Math.min(requests.length, answers.length) - 1] : recordedFor(request.brief);
      const usage: ModelUsage = { model: STAND_IN, inputTokens: request.brief.length, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
      if (!given || "failed" in given) return { ok: false, reason: "failed", usage };
      if ("refused" in given) return { ok: false, reason: "refused", usage };
      return { ok: true, answer: given, usage: { ...usage, outputTokens: given.css.length } };
    },
  };
}

function recordedFor(brief: string) {
  const words = brief.toLowerCase();
  return (RECORDED_FIRST_DESIGNS.find((r) => words.includes(r.when)) ?? RECORDED_FIRST_DESIGNS[0]).design;
}
