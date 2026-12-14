import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { log } from "../observability/log";
import { DESIGN_INSTRUCTIONS, designReference, directionsMessage, mixMessage, refineMessage } from "./design-instructions";
import { briefPictures, type DesignContext, type DesignModel, type DesignModelAnswer, type ModelUsage, type StepPicture } from "./design-model";

const Look = z.object({
  templateId: z.string(),
  css: z.string(),
  summary: z.string(),
  placements: z.array(z.object({ mediaId: z.string(), path: z.string() })),
});
const Directions = z.object({ directions: z.array(Look) });
const Step = z.object({
  reply: z.string(),
  css: z.string(),
  componentChanges: z.array(z.object({ path: z.string(), componentId: z.string(), props: z.string() })),
  newsDrafts: z.array(z.object({ title: z.string(), summary: z.string(), body: z.string() })),
  profileProposal: z.object({ shortBio: z.string().nullable(), longBio: z.string().nullable(), genre: z.string().nullable() }).nullable(),
});

/** Room for three Sites' CSS with thinking; streamed, so a long answer does not time out. */
const MAX_TOKENS = 64_000;
/** Give up before the request's own time limit (maxDuration 300s), so the session is marked failed rather than left unfinished. */
const TIMEOUT_MS = 270_000;

/** The parts of the SDK client the creator uses, so tests can stand in for it. */
export type DesignClient = Pick<Anthropic, "beta">;

/**
 * The creator on Anthropic's Claude models (ADR 0010), with Band CMS's own
 * key from ANTHROPIC_API_KEY. A request the model's safety checks decline is
 * passed to the server-side fallback model; one still declined is "refused".
 */
export function anthropicDesignModel(model: string, client: DesignClient = new Anthropic()): DesignModel {
  async function ask<T extends z.ZodType>(schema: T, context: DesignContext, message: string, pictures: StepPicture[] = []): Promise<DesignModelAnswer<z.infer<T>>> {
    try {
      const response = await client.beta.messages
        .stream(
          {
            model,
            max_tokens: MAX_TOKENS,
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            output_config: { effort: "high", format: betaZodOutputFormat(schema) },
            // The instructions and reference are the same for every brief: cached, they cost a tenth.
            system: [
              { type: "text", text: DESIGN_INSTRUCTIONS },
              { type: "text", text: designReference(context), cache_control: { type: "ephemeral" } },
            ],
            messages: [
              {
                role: "user",
                content: [
                  ...[...briefPictures(context), ...pictures].map((picture) => ({ type: "image" as const, source: { type: "base64" as const, media_type: picture.mediaType, data: picture.base64 } })),
                  { type: "text" as const, text: message },
                ],
              },
            ],
          },
          { timeout: TIMEOUT_MS, maxRetries: 0 },
        )
        .finalMessage();
      const usage: ModelUsage = {
        model: response.model,
        inputTokens: response.usage.input_tokens,
        outputTokens: response.usage.output_tokens,
        cacheReadTokens: response.usage.cache_read_input_tokens ?? 0,
        cacheWriteTokens: response.usage.cache_creation_input_tokens ?? 0,
      };
      if (response.stop_reason === "refusal") return { ok: false, reason: "refused", usage };
      if (!response.parsed_output) {
        log.warn("design.model_answer_unreadable", { model: response.model, stopReason: response.stop_reason });
        return { ok: false, reason: "failed", usage };
      }
      return { ok: true, answer: response.parsed_output as z.infer<T>, usage };
    } catch (error) {
      if (!(error instanceof Anthropic.AnthropicError)) throw error;
      const status = error instanceof Anthropic.APIError ? (error.status ?? null) : null;
      // A rejected key needs us, not the Designer: an error, so it is noticed.
      if (error instanceof Anthropic.AuthenticationError) log.error("design.model_key_rejected", { model, status });
      else log.warn("design.model_failed", { model, status, errorName: error.name });
      return { ok: false, reason: "failed", usage: null };
    }
  }

  return {
    name: model,
    async directions(request) {
      const answer = await ask(Directions, request, directionsMessage(request));
      return answer.ok ? { ...answer, answer: answer.answer.directions } : answer;
    },
    mix: (request) => ask(Look, request, mixMessage(request)),
    refine: (request) => ask(Step, request, refineMessage(request), request.pictures),
  };
}
