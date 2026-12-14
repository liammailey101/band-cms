import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { log } from "../observability/log";
import { DESIGN_INSTRUCTIONS, firstDesignBriefMessage, firstDesignReference } from "./design-instructions";
import type { DesignModel, DesignModelAnswer, FirstDesignRequest, ModelUsage } from "./design-model";

const FirstDesignAnswer = z.object({
  templateId: z.string(),
  css: z.string(),
  summary: z.string(),
});

/** Room for a whole Site's CSS with thinking; streamed, so a long answer does not time out. */
const MAX_TOKENS = 32_000;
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
  return {
    name: model,
    async firstDesign(request: FirstDesignRequest): Promise<DesignModelAnswer<z.infer<typeof FirstDesignAnswer>>> {
      try {
        const response = await client.beta.messages
          .stream({
            model,
            max_tokens: MAX_TOKENS,
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            output_config: { effort: "high", format: betaZodOutputFormat(FirstDesignAnswer) },
            // The instructions and reference are the same for every brief: cached, they cost a tenth.
            system: [
              { type: "text", text: DESIGN_INSTRUCTIONS },
              { type: "text", text: firstDesignReference(request), cache_control: { type: "ephemeral" } },
            ],
            messages: [{ role: "user", content: firstDesignBriefMessage(request) }],
          }, { timeout: TIMEOUT_MS, maxRetries: 0 })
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
        return { ok: true, answer: response.parsed_output, usage };
      } catch (error) {
        if (!(error instanceof Anthropic.AnthropicError)) throw error;
        const status = error instanceof Anthropic.APIError ? (error.status ?? null) : null;
        // A rejected key needs us, not the Designer: an error, so it is noticed.
        if (error instanceof Anthropic.AuthenticationError) log.error("design.model_key_rejected", { model, status });
        else log.warn("design.model_failed", { model, status, errorName: error.name });
        return { ok: false, reason: "failed", usage: null };
      }
    },
  };
}
