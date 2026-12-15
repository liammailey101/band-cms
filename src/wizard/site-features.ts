/**
 * What a New Site wizard asks a Site to be for, and which features it can
 * have (CONTEXT.md: New Site wizard, #292). A feature becomes Pages and a
 * place in the menu when the Site is built; the creator picks each one's
 * Page wireframe.
 */

export const SITE_PURPOSES = [
  { id: "official-site", label: "The full official site", hint: "Everything about the band in one place." },
  { id: "release-campaign", label: "A new release", hint: "A campaign for one album, EP or single." },
  { id: "touring", label: "Touring", hint: "Dates and tickets come first." },
  { id: "archive", label: "An archive or heritage site", hint: "A long history: every gig, record and song." },
  { id: "get-booked", label: "Getting booked", hint: "For function, tribute and wedding bands: show what you do and take enquiries." },
  { id: "fan-club", label: "The fan club first", hint: "Members, presale codes and fan stories." },
] as const;

export type SitePurpose = (typeof SITE_PURPOSES)[number]["id"];

/** Content the Artist may already have, counted to pre-tick features. */
export type ContentKind = "news" | "gigs" | "releases" | "songs" | "photo-galleries" | "video-galleries";

type Feature = {
  id: string;
  label: string;
  hint: string;
  /** Only on Sites on the Plus Plan (or Pro, which includes it). */
  plus?: true;
  /** The Content it shows, when it shows one kind. */
  content?: ContentKind;
};

export const SITE_FEATURES = [
  { id: "news", label: "News", hint: "Posts, newest first.", content: "news" },
  { id: "gigs", label: "Gigs", hint: "Upcoming shows with tickets, and past ones.", content: "gigs" },
  { id: "releases", label: "Releases", hint: "Albums, EPs and singles with listening links.", content: "releases" },
  { id: "songs", label: "Songs", hint: "Every song, with lyrics and notes.", content: "songs" },
  { id: "photos", label: "Photos", hint: "Photo galleries.", content: "photo-galleries" },
  { id: "videos", label: "Videos", hint: "Video galleries.", content: "video-galleries" },
  { id: "about", label: "About and line-up", hint: "The band's story and who is in it." },
  { id: "press-kit", label: "Press kit", hint: "Bio, press photos, quotes and a tech rider for promoters." },
  { id: "fan-club", label: "Fan club", hint: "Sign-up, member area and fan stories." },
  { id: "mailing-list", label: "Mailing list sign-up", hint: "Collect email addresses for Mailchimp or Kit." },
  { id: "contact", label: "Contact or booking form", hint: "Enquiries arrive in the admin Inbox." },
  { id: "search", label: "Search", hint: "Visitors search the whole Site." },
  { id: "shop", label: "Shop link", hint: "A link to the band's own store." },
  { id: "audio-player", label: "Audio player", hint: "Music keeps playing from page to page.", plus: true },
  { id: "links-page", label: "Links page", hint: "One page of links for social media bios.", plus: true },
  { id: "countdown", label: "Countdown", hint: "A launch page that counts down to a date.", plus: true },
  { id: "social-feed", label: "Instagram feed", hint: "The band's latest Instagram posts.", plus: true },
] as const satisfies readonly Feature[];

export type SiteFeature = (typeof SITE_FEATURES)[number]["id"];

const FEATURE_IDS: ReadonlySet<string> = new Set(SITE_FEATURES.map((f) => f.id));
const PLUS_FEATURES: ReadonlySet<string> = new Set(SITE_FEATURES.filter((f) => "plus" in f).map((f) => f.id));

export function isSitePurpose(value: string): value is SitePurpose {
  return SITE_PURPOSES.some((p) => p.id === value);
}

export function isSiteFeature(value: string): value is SiteFeature {
  return FEATURE_IDS.has(value);
}

export function isPlusFeature(id: string) {
  return PLUS_FEATURES.has(id);
}

/** What each purpose usually needs. */
const PURPOSE_FEATURES: Record<SitePurpose, readonly SiteFeature[]> = {
  "official-site": ["news", "gigs", "releases", "photos", "videos", "about", "press-kit", "mailing-list", "contact", "search", "shop"],
  "release-campaign": ["releases", "news", "videos", "about", "mailing-list", "shop"],
  touring: ["gigs", "news", "photos", "about", "mailing-list"],
  archive: ["news", "gigs", "releases", "songs", "photos", "videos", "about", "search"],
  "get-booked": ["about", "videos", "photos", "gigs", "press-kit", "contact"],
  "fan-club": ["fan-club", "news", "gigs", "about", "mailing-list"],
};

/**
 * The features to tick before the Designer adjusts them: what the purpose
 * usually needs and whatever Content the Artist already has, leaving out a
 * Content feature the Artist has nothing for once it has any Content at all
 * (so a band with no gigs gets no empty Gigs page). An Artist with no Content
 * yet, such as a new one, gets the purpose's features. Plus features are
 * never pre-ticked.
 */
export function suggestedFeatures(purpose: SitePurpose, counts: Partial<Record<ContentKind, number>>): SiteFeature[] {
  const hasAny = Object.values(counts).some((n) => (n ?? 0) > 0);
  return SITE_FEATURES.filter((feature) => {
    if ("plus" in feature) return false;
    const has = "content" in feature ? (counts[feature.content] ?? 0) > 0 : false;
    if (has) return true;
    if (!PURPOSE_FEATURES[purpose].includes(feature.id)) return false;
    return !(hasAny && "content" in feature);
  }).map((feature) => feature.id);
}
