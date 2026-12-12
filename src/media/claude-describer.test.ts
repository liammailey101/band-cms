import Anthropic from "@anthropic-ai/sdk";
import { describe, expect, it } from "vitest";
import { claudeDescriber } from "./claude-describer";

/** A stand-in for the SDK client: answers `messages.parse` as told, and keeps what it was sent. */
function clientAnswering(answer: () => unknown) {
  const sent: unknown[] = [];
  const client = { messages: { parse: async (request: unknown) => (sent.push(request), answer()) } } as unknown as Anthropic;
  return { client, sent };
}

const photo = { mediaId: "m1", bytes: new Uint8Array([1, 2, 3]), contentType: "image/webp", knownTags: ["live", "promo"], context: ["1979"] };

describe("looking at a photo with Claude", () => {
  it("sends the photo with the known tags and returns the suggested tags and alt text", async () => {
    const { client, sent } = clientAnswering(() => ({ stop_reason: "end_turn", parsed_output: { tags: ["on stage"], altText: "A singer at a microphone" } }));
    expect(await claudeDescriber(client).describe(photo)).toEqual({ tags: ["on stage"], altText: "A singer at a microphone" });
    const request = JSON.stringify(sent[0]);
    expect(request).toContain('"model":"claude-opus-5-5"');
    expect(request).toContain('"data":"AQID"');
    expect(request).toContain("Known tags: live, promo.");
    expect(request).toContain("Already known from where it is used: 1979.");
  });

  it("gives no tags when Claude declines, null when the request fails, and stops on bad credentials", async () => {
    expect(await claudeDescriber(clientAnswering(() => ({ stop_reason: "refusal", parsed_output: null })).client).describe(photo)).toEqual({ tags: [], altText: null });
    const failing = clientAnswering(() => {
      throw new Anthropic.InternalServerError(500, undefined, "boom", new Headers());
    });
    expect(await claudeDescriber(failing.client).describe(photo)).toBeNull();
    const signedOut = clientAnswering(() => {
      throw new Anthropic.AuthenticationError(401, undefined, "no key", new Headers());
    });
    await expect(claudeDescriber(signedOut.client).describe(photo)).rejects.toBeInstanceOf(Anthropic.AuthenticationError);
  });
});
