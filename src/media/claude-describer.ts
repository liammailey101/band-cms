import Anthropic from "@anthropic-ai/sdk";
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod";
import { z } from "zod";
import { log } from "../observability/log";
import type { PhotoDescriber } from "./tag-suggestions";

const MODEL = "claude-opus-5-5";

const Suggestion = z.object({
  tags: z.array(z.string()),
  altText: z.string(),
});

const INSTRUCTIONS = `You help tag a band's photo archive so staff can find photos later.
Look at the photo and give:
- tags: up to 3 tags from the known list for what kind of photo it is (for example on stage, backstage, crowd, promo, studio). Use only tags from the known list. Never name or guess who anyone is.
- altText: one plain sentence (under 200 characters) saying what the photo shows, for people who can't see it. Describe people by what they are doing ("a singer at a microphone"), never by who they might be. Don't start with "Image of" or "Photo of".`;

/**
 * Looks at photos with Claude. Credentials come from the environment (`ant auth login`, or
 * ANTHROPIC_API_KEY). A photo Claude declines to describe gets no tags from it; a failed request
 * gives null, so the next run tries again. Either way the item keeps the tags from where it is used.
 */
export function claudeDescriber(client = new Anthropic()): PhotoDescriber {
  return {
    async describe({ mediaId, bytes, contentType, knownTags, context }) {
      try {
        const response = await client.messages.parse({
          model: MODEL,
          max_tokens: 2000,
          output_config: { effort: "low", format: zodOutputFormat(Suggestion) },
          system: INSTRUCTIONS,
          messages: [
            {
              role: "user",
              content: [
                { type: "image", source: { type: "base64", media_type: contentType as "image/webp", data: Buffer.from(bytes).toString("base64") } },
                {
                  type: "text",
                  text: `Known tags: ${knownTags.join(", ")}.${context.length > 0 ? ` Already known from where it is used: ${context.join(", ")}.` : ""}`,
                },
              ],
            },
          ],
        });
        if (response.stop_reason === "refusal" || !response.parsed_output) {
          // Looked, and declined: not sent again on the next run.
          log.info("media.describe_skipped", { mediaId, stopReason: response.stop_reason });
          return { tags: [], altText: null };
        }
        return { tags: response.parsed_output.tags, altText: response.parsed_output.altText };
      } catch (error) {
        if (!(error instanceof Anthropic.APIError) || error instanceof Anthropic.AuthenticationError) throw error;
        log.warn("media.describe_failed", { mediaId, status: error.status });
        return null;
      }
    },
  };
}
