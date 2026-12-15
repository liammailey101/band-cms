import type { ReleaseType } from "../db/schema";
import type { SiteRelease } from "./releases-public";

/**
 * A Release as schema.org structured data (a MusicAlbum with its tracks), so
 * search engines can show it. The Release Detail layout's header puts it on
 * the Page as JSON-LD (with `jsonLdScript` from json-ld.ts).
 */

const SCHEMA = "https://schema.org";

const RELEASE_KIND: Record<ReleaseType, { release?: string; production?: string }> = {
  album: { release: "AlbumRelease", production: "StudioAlbum" },
  ep: { release: "EPRelease" },
  single: { release: "SingleRelease" },
  live: { release: "AlbumRelease", production: "LiveAlbum" },
  compilation: { release: "AlbumRelease", production: "CompilationAlbum" },
  other: {},
};

/** A track length as written ("3:45", "1:02:03") as an ISO 8601 duration ("PT3M45S"), or null when it isn't one. */
function isoDuration(length: string | null) {
  const parts = length?.match(/^(?:(\d+):)?(\d{1,2}):(\d{2})$/);
  if (!parts) return null;
  const [, h, m, s] = parts;
  return `PT${h ? `${Number(h)}H` : ""}${Number(m)}M${Number(s)}S`;
}

/** `upcoming`: the Release is still to come, so it has no publish date yet. */
export function releaseAlbum(release: SiteRelease, artistName: string, { upcoming = false }: { upcoming?: boolean } = {}) {
  const kind = RELEASE_KIND[release.type];
  return {
    "@context": SCHEMA,
    "@type": "MusicAlbum",
    name: release.title,
    ...(artistName ? { byArtist: { "@type": "MusicGroup", name: artistName } } : {}),
    ...(upcoming ? {} : { datePublished: release.releaseDate }),
    ...(kind.release ? { albumReleaseType: `${SCHEMA}/${kind.release}` } : {}),
    ...(kind.production ? { albumProductionType: `${SCHEMA}/${kind.production}` } : {}),
    ...(release.label ? { recordLabel: { "@type": "Organization", name: release.label } } : {}),
    ...(release.tracks.length > 0
      ? {
          numTracks: release.tracks.length,
          track: release.tracks.map((track, i) => {
            const duration = isoDuration(track.length);
            return { "@type": "MusicRecording", position: i + 1, name: track.title, ...(duration ? { duration } : {}) };
          }),
        }
      : {}),
  };
}
