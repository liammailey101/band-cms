import { writeFile } from "node:fs/promises";
import path from "node:path";
import { z } from "zod";
import { isUuid } from "../admin/uuid";
import type { PhotoDescriber } from "./tag-suggestions";

/** A photo handed out to be looked at by hand: its copy is `<mediaId>.webp` in the folder. */
export type HandedOutPhoto = { mediaId: string; knownTags: readonly string[]; context: readonly string[] };

/**
 * Hands each photo out instead of looking at it (#124, run without an API key): writes its copy to
 * `dir` and notes what is known about it, then says it couldn't look, so the photo stays waiting.
 * Whoever looks (a Claude session on the laptop, under its own plan) writes a looks file for
 * `describerFromLooks`.
 */
export function handOutPhotos(dir: string): PhotoDescriber & { handedOut(): HandedOutPhoto[] } {
  const handedOut: HandedOutPhoto[] = [];
  return {
    async describe({ mediaId, bytes, knownTags, context }) {
      await writeFile(path.join(dir, `${mediaId}.webp`), bytes);
      handedOut.push({ mediaId, knownTags, context });
      return null;
    },
    handedOut: () => [...handedOut],
  };
}

/** A looks file: what was seen in each photo, by its media id. */
const Looks = z.record(
  z.string().refine(isUuid, "a media id"),
  z.object({ tags: z.array(z.string()), altText: z.string().nullish() }),
);

/**
 * Takes back what was seen by hand. A photo missing from the looks, or with neither tags nor alt text
 * (a placeholder), wasn't looked at yet (null), so a later run with more looks picks it up. Tags are
 * still kept only where they match known tags.
 */
export function describerFromLooks(looks: unknown): PhotoDescriber {
  const seen = Looks.parse(looks);
  return {
    async describe({ mediaId }) {
      const look = seen[mediaId];
      if (!look || (look.tags.length === 0 && !look.altText?.trim())) return null;
      return { tags: look.tags, altText: look.altText ?? null };
    },
  };
}
