import type { VideoSource } from "../db/schema";

/**
 * Video links Editors paste into a Video gallery, read as the video they
 * name. Only YouTube and Vimeo addresses are understood; anything else is
 * refused rather than embedded, since a Site embeds only these two players.
 */

export type EmbeddedVideo = { source: Exclude<VideoSource, "upload">; ref: string };

/** The sites videos are embedded from, by name. */
export const EMBED_SOURCE_NAMES: Record<EmbeddedVideo["source"], string> = { youtube: "YouTube", vimeo: "Vimeo" };

const YOUTUBE_ID = /^[A-Za-z0-9_-]{11}$/;
const YOUTUBE_HOSTS = new Set(["youtube.com", "www.youtube.com", "m.youtube.com", "music.youtube.com", "youtube-nocookie.com", "www.youtube-nocookie.com"]);
const VIMEO_HOSTS = new Set(["vimeo.com", "www.vimeo.com", "player.vimeo.com"]);

/** The YouTube or Vimeo video a link names, or null when it names none. */
export function parseVideoLink(text: string): EmbeddedVideo | null {
  let url: URL;
  try {
    url = new URL(/^[a-z][a-z0-9+.-]*:/i.test(text.trim()) ? text.trim() : `https://${text.trim()}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);

  if (host === "youtu.be") return youtube(parts[0]);
  if (YOUTUBE_HOSTS.has(host)) {
    if (parts[0] === "watch") return youtube(url.searchParams.get("v"));
    if (["embed", "shorts", "live", "v"].includes(parts[0] ?? "")) return youtube(parts[1]);
    return null;
  }

  if (VIMEO_HOSTS.has(host)) {
    // vimeo.com/123, vimeo.com/123/abc (unlisted), vimeo.com/channels/x/123, player.vimeo.com/video/123?h=abc
    const at = parts.findIndex((part) => /^\d+$/.test(part));
    if (at < 0) return null;
    const id = parts[at];
    const hash = url.searchParams.get("h") ?? parts[at + 1];
    return { source: "vimeo", ref: hash && /^[0-9a-f]{8,20}$/i.test(hash) ? `${id}/${hash.toLowerCase()}` : id };
  }
  return null;
}

function youtube(id: string | null | undefined): EmbeddedVideo | null {
  return id && YOUTUBE_ID.test(id) ? { source: "youtube", ref: id } : null;
}

/** Whether a stored ref is one this source could hold, for refs posted back from the form. */
export function isVideoRef(source: Exclude<VideoSource, "upload">, ref: string) {
  return source === "youtube" ? YOUTUBE_ID.test(ref) : /^\d{1,15}(?:\/[0-9a-f]{8,20})?$/.test(ref);
}

/**
 * The player a Site embeds for a video (set to start at once when the
 * visitor has just chosen to play it): YouTube's privacy-enhanced player
 * and Vimeo's with Do Not Track, so neither sets tracking cookies before
 * the visitor plays.
 */
export function embedUrl(video: EmbeddedVideo, options: { autoplay?: boolean } = {}) {
  const play = options.autoplay ? "&autoplay=1" : "";
  if (video.source === "youtube") return `https://www.youtube-nocookie.com/embed/${video.ref}?rel=0${play}`;
  const [id, hash] = video.ref.split("/");
  return `https://player.vimeo.com/video/${id}?dnt=1${hash ? `&h=${hash}` : ""}${play}`;
}

/** The video's own page, for visitors whose browser won't show the player. */
export function watchUrl(video: EmbeddedVideo) {
  if (video.source === "youtube") return `https://www.youtube.com/watch?v=${video.ref}`;
  return `https://vimeo.com/${video.ref}`;
}
