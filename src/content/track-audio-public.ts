import type { QueueTrack } from "../components/audio-queue";
import { resolveMedia } from "../components/media";
import type { Db } from "../db/client";
import type { ReleaseTrack } from "../db/schema";
import { loadArtistMedia } from "../media/media";

/**
 * What plays Release tracks on a Site (#184, #185): each track with the
 * address of its audio, or null when it has none the Site can play (no
 * audio chosen, or the file has since gone from the library).
 */
export async function playableTracks(db: Pick<Db, "select">, artistId: string, items: readonly { release: string; track: ReleaseTrack }[]): Promise<(QueueTrack | null)[]> {
  const audio = await loadArtistMedia(db, artistId, items.flatMap(({ track }) => (track.audio ? [track.audio.media] : [])));
  return items.map(({ release, track }) => {
    const file = track.audio ? audio.get(track.audio.media) : undefined;
    return track.audio && file?.kind === "audio" ? { src: resolveMedia(file).src, title: track.title, release, clip: track.audio.part === "clip" } : null;
  });
}
