import {
  siApplemusic,
  siBandcamp,
  siBandsintown,
  siBluesky,
  siBuymeacoffee,
  siDeezer,
  siDiscord,
  siFacebook,
  siInstagram,
  siKofi,
  siMastodon,
  siPatreon,
  siSoundcloud,
  siSpotify,
  siSubstack,
  siThreads,
  siTidal,
  siTiktok,
  siTwitch,
  siX,
  siYoutube,
} from "simple-icons";

/**
 * Icons for the sites bands link to, from Simple Icons (CC0): each an SVG
 * path on a 24 by 24 grid. A link to any other site gets a plain link icon.
 */
const BRAND_ICONS: [RegExp, string][] = [
  [/(^|\.)instagram\.com$/, siInstagram.path],
  [/(^|\.)(facebook\.com|fb\.com)$/, siFacebook.path],
  [/(^|\.)(x\.com|twitter\.com)$/, siX.path],
  [/(^|\.)tiktok\.com$/, siTiktok.path],
  [/(^|\.)(youtube\.com|youtu\.be)$/, siYoutube.path],
  [/(^|\.)spotify\.com$/, siSpotify.path],
  [/(^|\.)bandcamp\.com$/, siBandcamp.path],
  [/(^|\.)(bandsintown\.com|bnds\.us)$/, siBandsintown.path],
  [/(^|\.)soundcloud\.com$/, siSoundcloud.path],
  [/(^|\.)music\.apple\.com$/, siApplemusic.path],
  [/(^|\.)deezer\.com$/, siDeezer.path],
  [/(^|\.)tidal\.com$/, siTidal.path],
  [/(^|\.)threads\.(net|com)$/, siThreads.path],
  [/(^|\.)bsky\.app$/, siBluesky.path],
  [/(^|\.)(mastodon\.social|mastodon\.online)$/, siMastodon.path],
  [/(^|\.)(discord\.gg|discord\.com)$/, siDiscord.path],
  [/(^|\.)twitch\.tv$/, siTwitch.path],
  [/(^|\.)patreon\.com$/, siPatreon.path],
  [/(^|\.)substack\.com$/, siSubstack.path],
  [/(^|\.)ko-fi\.com$/, siKofi.path],
  [/(^|\.)buymeacoffee\.com$/, siBuymeacoffee.path],
];

/** A chain link, for sites without their own icon. */
const LINK_ICON =
  "M10.6 13.4a1 1 0 0 1 0-1.4l3.5-3.5a1 1 0 1 1 1.4 1.4L12 13.4a1 1 0 0 1-1.4 0zM8.5 19.1a4 4 0 0 1-2.8-6.8l2.1-2.1a1 1 0 1 1 1.4 1.4l-2.1 2.1a2 2 0 1 0 2.8 2.8l2.1-2.1a1 1 0 1 1 1.4 1.4l-2.1 2.1a4 4 0 0 1-2.8 1.2zm7.6-5.2a1 1 0 0 1-.7-1.7l2.1-2.1a2 2 0 1 0-2.8-2.8l-2.1 2.1a1 1 0 1 1-1.4-1.4l2.1-2.1a4 4 0 1 1 5.6 5.6l-2.1 2.1a1 1 0 0 1-.7.3z";

/** The icon's SVG path for a link's address. */
export function brandIconPath(url: string) {
  let host = "";
  try {
    host = new URL(url).hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return LINK_ICON;
  }
  return BRAND_ICONS.find(([pattern]) => pattern.test(host))?.[1] ?? LINK_ICON;
}
