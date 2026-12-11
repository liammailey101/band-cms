import { embedUrl, parseVideoLink, EMBED_SOURCE_NAMES } from "../content/video-links";

/**
 * Players the Embed Component can show: Spotify, Bandcamp, YouTube and
 * Vimeo. Designers paste the page's address (Bandcamp: the address, or the
 * whole code, from its Share / Embed box); anything else is refused, so a
 * Site only ever frames these players.
 */

export type EmbedPlayer = { provider: "spotify" | "bandcamp" | "youtube" | "vimeo"; src: string; name: string; video: boolean };

const SPOTIFY_KINDS = new Set(["track", "album", "playlist", "artist", "episode", "show"]);
const SPOTIFY_ID = /^[A-Za-z0-9]{22}$/;
const BANDCAMP_PART = /^[a-z_]+=[A-Za-z0-9_.-]+$/;

/** The player a pasted address or embed code names, or null if it is none of the players a Site embeds. */
export function parseEmbed(raw: string): EmbedPlayer | null {
  let text = raw.trim();
  const iframeSrc = /<iframe\b[^>]*\bsrc="([^"]+)"/i.exec(text);
  if (iframeSrc) text = iframeSrc[1].replaceAll("&amp;", "&");
  if (!text || text.length > 2000) return null;
  let url: URL;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  const host = url.hostname.toLowerCase();
  const parts = url.pathname.split("/").filter(Boolean);

  if (host === "open.spotify.com") {
    const rest = parts[0]?.startsWith("intl-") ? parts.slice(1) : parts;
    const [kind, id] = rest[0] === "embed" ? rest.slice(1) : rest;
    if (!kind || !SPOTIFY_KINDS.has(kind) || !id || !SPOTIFY_ID.test(id)) return null;
    return { provider: "spotify", src: `https://open.spotify.com/embed/${kind}/${id}`, name: "Spotify", video: false };
  }

  if (host === "bandcamp.com" && parts[0] === "EmbeddedPlayer") {
    const settings = parts.slice(1);
    if (settings.length === 0 || !settings.every((part) => BANDCAMP_PART.test(part))) return null;
    if (!settings.some((part) => /^(album|track)=\d+$/.test(part))) return null;
    return { provider: "bandcamp", src: `https://bandcamp.com/EmbeddedPlayer/${settings.join("/")}/`, name: "Bandcamp", video: false };
  }

  const video = parseVideoLink(text);
  if (video) return { provider: video.source, src: embedUrl(video), name: EMBED_SOURCE_NAMES[video.source], video: true };
  return null;
}

/** A Release's player on a streaming service: its address and the height it needs. */
export type StreamingPlayer = { src: string; height: number };

/**
 * The player for a Release's link on Spotify or Apple Music (the services
 * with a player a Site can frame), or null for any other link: Spotify's
 * album, playlist and artist players are 352 pixels tall and its track
 * player 152; Apple Music's 450, or 175 for one song (`?i=`).
 */
export function streamingPlayer(service: string, link: string): StreamingPlayer | null {
  if (service === "spotify") {
    const player = parseEmbed(link);
    if (player?.provider !== "spotify") return null;
    return { src: player.src, height: player.src.includes("/embed/track/") ? 152 : 352 };
  }
  if (service === "apple-music") {
    let url: URL;
    try {
      url = new URL(link);
    } catch {
      return null;
    }
    if (url.protocol !== "https:" || url.hostname.toLowerCase() !== "music.apple.com") return null;
    return { src: `https://embed.music.apple.com${url.pathname}${url.search}`, height: url.searchParams.has("i") ? 175 : 450 };
  }
  return null;
}
