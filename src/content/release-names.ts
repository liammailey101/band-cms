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
