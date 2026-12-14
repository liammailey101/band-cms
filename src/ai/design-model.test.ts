import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { anthropicDesignModel, type DesignClient } from "./anthropic-design-model";
import { chosenDesignModel, costEstimateUsd, type DirectionsRequest } from "./design-model";

const request: DirectionsRequest = {
  artistName: "The Undertones",
  siteName: "Main",
  brief: "Punk, black and white.",
  templates: [{ id: "photo-hero", name: "Photo hero", description: "A big photo." }],
  classNames: ".c-header: Header: the whole header",
  fonts: ["Anton", "Inter"],
  images: [],
  references: [],
};

/** A client whose stream ends with `message`, or throws `error`; what it was asked is kept. */
function fakeClient(outcome: { message?: Record<string, unknown>; error?: Error }) {
  const asked: Record<string, unknown>[] = [];
  const client = {
    beta: {
      messages: {
        stream(params: Record<string, unknown>) {
          asked.push(params);
          return {
            async finalMessage() {
              if (outcome.error) throw outcome.error;
              return outcome.message;
            },
          };
        },
      },
    },
  } as unknown as DesignClient;
  return { client, asked };
}

const usage = { input_tokens: 9000, output_tokens: 3000, cache_read_input_tokens: 8000, cache_creation_input_tokens: 0 };

describe("which model the creator uses", () => {
  it("is Claude Fable 5.2 in production, Haiku 5.5 for local trials, a named model when set, and the stand-in with no key needed", () => {
    expect(chosenDesignModel({ ANTHROPIC_API_KEY: "k", NODE_ENV: "production" })).toEqual({ kind: "anthropic", model: "claude-fable-5-2" });
    // Local trials stay cheap unless a model is named.
    expect(chosenDesignModel({ ANTHROPIC_API_KEY: "k", NODE_ENV: "development" })).toEqual({ kind: "anthropic", model: "claude-haiku-5-5" });
    expect(chosenDesignModel({ ANTHROPIC_API_KEY: "k", AI_DESIGN_MODEL: "claude-fable-5-2" })).toEqual({ kind: "anthropic", model: "claude-fable-5-2" });
    expect(chosenDesignModel({ ANTHROPIC_API_KEY: "k", AI_DESIGN_MODEL: "claude-haiku-5-5" })).toEqual({ kind: "anthropic", model: "claude-haiku-5-5" });
    expect(chosenDesignModel({ AI_DESIGN_MODEL: "stand-in" })).toEqual({ kind: "stand-in" });
  });

  it("is not set up without a key", () => {
    expect(chosenDesignModel({})).toBeNull();
    expect(chosenDesignModel({ ANTHROPIC_API_KEY: " ", AI_DESIGN_MODEL: "claude-haiku-5-5" })).toBeNull();
  });
});

describe("cost estimate", () => {
  it("prices tokens from the price list, cache reads cheaply", () => {
    // 9,000 × $8 + 3,000 × $40 + 8,000 × $0.20, per million.
    expect(costEstimateUsd({ model: "claude-fable-5-2", inputTokens: 9000, outputTokens: 3000, cacheReadTokens: 8000, cacheWriteTokens: 0 })).toBe(0.1936);
    expect(costEstimateUsd({ model: "stand-in", inputTokens: 9000, outputTokens: 3000, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBe(0);
    expect(costEstimateUsd({ model: "some-new-model", inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 })).toBeNull();
  });
});

describe("the creator on Anthropic's models", () => {
  it("asks the chosen model for directions with structured output, server-side fallbacks and the reference cached", async () => {
    const design = { templateId: "photo-hero", css: ".c-header { color: red; }", summary: "Loud." };
    const { client, asked } = fakeClient({ message: { model: "claude-fable-5-2", stop_reason: "end_turn", usage, parsed_output: { directions: [design] } } });

    const answer = await anthropicDesignModel("claude-fable-5-2", client).directions(request);

    expect(answer).toEqual({ ok: true, answer: [design], usage: { model: "claude-fable-5-2", inputTokens: 9000, outputTokens: 3000, cacheReadTokens: 8000, cacheWriteTokens: 0 } });
    const [params] = asked;
    expect(params).toMatchObject({ model: "claude-fable-5-2", fallbacks: "default", betas: ["server-side-fallback-2026-07-01"], output_config: { effort: "high" } });
    expect(params).not.toHaveProperty("thinking");
    const system = params.system as { text: string; cache_control?: unknown }[];
    expect(system[1]).toMatchObject({ cache_control: { type: "ephemeral" } });
    expect(system[1].text).toContain(".c-header: Header");
    expect(JSON.stringify(params.messages)).toContain("Punk, black and white.");
    expect(JSON.stringify(params.messages)).toContain("three Design directions");
  });

  it("asks for a mix with the directions offered and what the Designer asked", async () => {
    const look = { templateId: "photo-hero", css: ".c-header { color: red; }", summary: "Loud." };
    const { client, asked } = fakeClient({ message: { model: "claude-fable-5-2", stop_reason: "end_turn", usage, parsed_output: look } });

    const { retry: _, ...context } = request;
    const answer = await anthropicDesignModel("claude-fable-5-2", client).mix({ ...context, offered: [{ ...look, number: 2 }], instruction: "fonts of 2, colours of 1" });

    expect(answer).toMatchObject({ ok: true, answer: look });
    const message = JSON.stringify(asked[0].messages);
    expect(message).toContain("Direction 2:");
    expect(message).toContain("fonts of 2, colours of 1");
  });

  it("says when the model declined, and when its answer could not be read", async () => {
    const refused = fakeClient({ message: { model: "claude-fable-5-2", stop_reason: "refusal", usage, parsed_output: null } });
    const unreadable = fakeClient({ message: { model: "claude-fable-5-2", stop_reason: "max_tokens", usage, parsed_output: null } });

    expect(await anthropicDesignModel("claude-fable-5-2", refused.client).directions(request)).toMatchObject({ ok: false, reason: "refused" });
    expect(await anthropicDesignModel("claude-fable-5-2", unreadable.client).directions(request)).toMatchObject({ ok: false, reason: "failed" });
  });

  it("puts what was wrong with the last answer in a retry", async () => {
    const { client, asked } = fakeClient({ message: { model: "claude-fable-5-2", stop_reason: "end_turn", usage, parsed_output: null } });

    await anthropicDesignModel("claude-fable-5-2", client).directions({ ...request, retry: { answer: [{ templateId: "photo-hero", css: "@import x;", summary: "" }], problem: "No @import." } });

    expect(JSON.stringify(asked[0].messages)).toContain("No @import.");
  });

  it("treats a failed request as no answer, but lets other errors through", async () => {
    const failed = fakeClient({ error: new Anthropic.APIConnectionError({ message: "down" }) });
    const bug = fakeClient({ error: new TypeError("bug") });

    expect(await anthropicDesignModel("claude-fable-5-2", failed.client).directions(request)).toEqual({ ok: false, reason: "failed", usage: null });
    await expect(anthropicDesignModel("claude-fable-5-2", bug.client).directions(request)).rejects.toThrow("bug");
  });
});
