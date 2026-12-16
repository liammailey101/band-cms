import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import { z } from "zod";
import { log } from "../observability/log";
import { DESIGN_INSTRUCTIONS, QUESTION_INSTRUCTIONS, WIZARD_DESIGN_INSTRUCTIONS, designReference, directionsMessage, mixMessage, questionsMessage, refineMessage, wizardDirectionsMessage, wizardMixMessage, wizardReference } from "./design-instructions";
import { briefPictures, type DesignContext, type DesignModel, type DesignModelAnswer, type ModelUsage, type StepPicture, type WizardDesignContext } from "./design-model";

const Look = z.object({
  templateId: z.string(),
  css: z.string(),
  summary: z.string(),
  placements: z.array(z.object({ mediaId: z.string(), path: z.string() })),
});
const Directions = z.object({ directions: z.array(Look) });
/** A Creator ask (#300): a question with a few short answers (or none, to type one), or a file, saying what it is for and how big. */
const AskIdeaSchema = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("question"), text: z.string(), choices: z.array(z.string()) }),
  z.object({ kind: z.literal("file"), text: z.string() }),
]);
const Step = z.object({
  reply: z.string(),
  css: z.string(),
  componentChanges: z.array(z.object({ path: z.string(), componentId: z.string(), props: z.string() })),
  newsDrafts: z.array(z.object({ title: z.string(), summary: z.string(), body: z.string() })),
  profileProposal: z.object({ shortBio: z.string().nullable(), longBio: z.string().nullable(), genre: z.string().nullable() }).nullable(),
  asks: z.array(AskIdeaSchema),
});

const Questions = z.object({
  answeredByBrief: z.array(z.string()),
  questions: z.array(
    z.object({
      topic: z.string(),
      question: z.string(),
      answers: z.array(z.object({ label: z.string(), picture: z.object({ kind: z.enum(["palette", "type", "none"]), colours: z.array(z.string()), font: z.string() }) })),
    }),
  ),
});

const WireframeLook = z.object({
  name: z.string(),
  why: z.string(),
  siteWireframe: z.string(),
  pages: z.array(z.object({ kind: z.string(), wireframe: z.string() })),
  css: z.string(),
});
const WireframeDirections = z.object({ directions: z.array(WireframeLook) });

/** How a request is put to the model: the system text (the last part cached), and how hard it thinks. */
type Ask = { system: string[]; effort: "high" | "medium"; maxTokens: number; timeoutMs: number };

/** Room for three Sites' CSS with thinking; streamed, so a long answer does not time out. */
const MAX_TOKENS = 64_000;
/** Give up before the request's own time limit (maxDuration 300s), so the session is marked failed rather than left unfinished. */
const TIMEOUT_MS = 270_000;
/** Design questions: under their route's maxDuration (120s). */
const QUESTIONS_TIMEOUT_MS = 100_000;

/** The parts of the SDK client the creator uses, so tests can stand in for it. */
export type DesignClient = Pick<Anthropic, "beta">;

/**
 * The creator on Anthropic's Claude models (ADR 0010), with Band CMS's own
 * key from ANTHROPIC_API_KEY. A request the model's safety checks decline is
 * passed to the server-side fallback model; one still declined is "refused".
 */
export function anthropicDesignModel(model: string, client: DesignClient = new Anthropic()): DesignModel {
  /** A design request: the instructions and the reference (the same for every brief, so cached), thinking hard. */
  const designing = (context: DesignContext): Ask => ({ system: [DESIGN_INSTRUCTIONS, designReference(context)], effort: "high", maxTokens: MAX_TOKENS, timeoutMs: TIMEOUT_MS });

  /** A wizard design request (#295): the wizard instructions and the wireframe reference, cached, thinking hard. */
  const designingWizard = (context: WizardDesignContext): Ask => ({ system: [WIZARD_DESIGN_INSTRUCTIONS, wizardReference(context)], effort: "high", maxTokens: MAX_TOKENS, timeoutMs: TIMEOUT_MS });

  async function ask<T extends z.ZodType>(
    schema: T,
    how: Ask,
    context: Pick<DesignContext, "images" | "references">,
    message: string,
    pictures: StepPicture[] = [],
  ): Promise<DesignModelAnswer<z.infer<T>>> {
    try {
      const response = await client.beta.messages
        .stream(
          {
            model,
            max_tokens: how.maxTokens,
            betas: ["server-side-fallback-2026-07-01"],
            fallbacks: "default",
            output_config: { effort: how.effort, format: betaZodOutputFormat(schema) },
            // The system text is the same for every brief: cached, it costs a tenth.
            system: how.system.map((text, i) => (i === how.system.length - 1 ? { type: "text" as const, text, cache_control: { type: "ephemeral" as const } } : { type: "text" as const, text })),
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
          { timeout: how.timeoutMs, maxRetries: 0 },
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
      const answer = await ask(Directions, designing(request), request, directionsMessage(request));
      return answer.ok ? { ...answer, answer: answer.answer.directions } : answer;
    },
    mix: (request) => ask(Look, designing(request), request, mixMessage(request)),
    refine: (request) => ask(Step, designing(request), request, refineMessage(request), request.pictures),
    async wizardDirections(request) {
      const answer = await ask(WireframeDirections, designingWizard(request), request, wizardDirectionsMessage(request));
      return answer.ok ? { ...answer, answer: answer.answer.directions } : answer;
    },
    wizardMix: (request) => ask(WireframeLook, designingWizard(request), request, wizardMixMessage(request)),
    // A few short questions: less thinking and room than a design.
    questions: (request) => ask(Questions, { system: [QUESTION_INSTRUCTIONS], effort: "medium", maxTokens: 8_000, timeoutMs: QUESTIONS_TIMEOUT_MS }, request, questionsMessage(request)),
  };
}
