import type { ReleaseType, StreamingService } from "../db/schema";

/** How Sites and admin screens name release types and streaming services. */

export const RELEASE_TYPE_LABELS: Record<ReleaseType, string> = {
  album: "Album",
  ep: "EP",
  single: "Single",
  live: "Live album",
  compilation: "Compilation",
  other: "Other",
};

/** Plural headings for a discography grouped by type. */
export const RELEASE_TYPE_GROUPS: Record<ReleaseType, string> = {
  album: "Albums",
  ep: "EPs",
  single: "Singles",
  live: "Live albums",
  compilation: "Compilations",
  other: "Other releases",
};

export const STREAMING_SERVICE_LABELS: Record<StreamingService, string> = {
  spotify: "Spotify",
  "apple-music": "Apple Music",
  "youtube-music": "YouTube Music",
  "amazon-music": "Amazon Music",
  tidal: "TIDAL",
  deezer: "Deezer",
  bandcamp: "Bandcamp",
  soundcloud: "SoundCloud",
};

/**
 * A Designer's own names for release types, one type a line, as
 * "album | Studio Albums | Studio Album" (the type, then names in an order
 * the setting gives), in the order the lines give. Null when a line names
 * no release type or has more names than `names`.
 */
export function parseReleaseTypeLines(text: string, names: number): { type: ReleaseType; names: string[] }[] | null {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  const found: { type: ReleaseType; names: string[] }[] = [];
  for (const line of lines) {
    const [type, ...rest] = line.split("|").map((part) => part.trim());
    if (!(type in RELEASE_TYPE_LABELS) || rest.length > names || found.some((f) => f.type === type)) return null;
    found.push({ type: type as ReleaseType, names: rest });
  }
  return found;
}

/** What one Release of this type is called: the Designer's name from these lines (one name a line), else the usual one. */
export function releaseTypeName(type: ReleaseType, lines: string) {
  return parseReleaseTypeLines(lines, 1)?.find((l) => l.type === type)?.names[0] || RELEASE_TYPE_LABELS[type];
}
