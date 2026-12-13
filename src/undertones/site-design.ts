import type { ThemeTokens } from "../themes/tokens";
import type { ContentType } from "../db/schema";

/**
 * The Undertones Site's look (issue #85), from the old site's design
 * (project files undertones/design-brief.md): Theme tokens first, then a
 * little customer CSS for what no token or Component setting covers yet.
 */

export const UNDERTONES_TOKENS: ThemeTokens = {
  background: "#0b0b0c",
  // The old site's main was pure black; header and footer just off it.
  contentBackground: "#000000",
  surface: "#16161a",
  text: "#d4d4d0",
  headingText: "#f5f5f4",
  mutedText: "#a3a3a0",
  primary: "#f2b705",
  onPrimary: "#000000",
  link: "#f2b705",
  headingFont: "anton",
  bodyFont: "arial",
  spacing: 8,
  radius: 4,
  buttonStyle: "solid",
  headingCase: "uppercase",
  // Anton is heavy already: the old site set it at its regular weight.
  headingWeight: "regular",
  contentWidth: 1152,
};

/** One Component of a Page the build makes: its type and the settings it is given (the rest take the Component's defaults). */
export type ComponentSpec = {
  type: string;
  props: Record<string, unknown>;
  /** A layout Component's contents (such as Columns), slot by slot. */
  slots?: ComponentSpec[][];
};

const NAVIGATION = [
  "News | /news",
  "Tour dates | /tour-dates",
  "Music | /music",
  "Videos | /videos",
  "Photos | /photos",
  "Rocking Humdingers Club | /rocking-humdingers-club",
].join("\n");

/** The Site frame, top to bottom. "page-content" is where each Page's own Components go. */
export const UNDERTONES_FRAME: ComponentSpec[] = [
  // The old site's bar had no message when it was migrated: it stays hidden until an Editor writes one.
  { type: "announcement-bar", props: { message: "", linkLabel: "Read more →", link: "", dismissable: true } },
  {
    type: "header",
    props: {
      navigation: NAVIGATION,
      shopLabel: "Shop",
      shopLink: "https://the-undertones.tmstor.es",
      shopNewTab: true,
      searchLink: "/search",
      phoneMenu: "full-screen",
      // As the old site: logo at the far left, menu at the far right.
      width: "full",
      showLogo: true,
      showName: false,
    },
  },
  { type: "page-content", props: {} },
  {
    type: "footer",
    props: {
      links: ["Contact | /contact", "Privacy & cookies | /privacy", "Terms of use | /terms"].join("\n"),
      text: "© {year} Do The Fast Ltd",
      showSocial: true,
    },
  },
];

/**
 * The home Page, top to bottom (#82, #84): the band photo across the Page in
 * its own shape, never cropped, with the VHS effect, the social icons down
 * its right edge, a fade into the Page and the latest News post over its
 * bottom, under a main heading only screen readers read; then the News boxes.
 */
export function undertonesHome(images: { homeHero: string }): ComponentSpec[] {
  return [
    {
      type: "hero-banner",
      // As the old home page: the VHS effect never stops (LL chose this on Dec 13, knowing it fails WCAG 2.2.2; less-motion visitors still get the still photo).
      props: { image: images.homeHero, heading: "The Undertones", headingLevel: "1", hideHeading: true, height: "photo", effect: "vhs", effectMotion: "forever", fade: true, showSocial: true, featureNews: true, featuredLeaveOut: "live review, club" },
    },
    // Up to five boxes under a News heading, leaving out the post over the hero (shown first on phones instead); no All news link, as before.
    {
      type: "news-latest",
      props: { heading: "News", count: 5, tag: "", leaveOut: "live review, club", moreLink: "", moreLabel: "", showAuthor: false, layout: "boxes", leaveOutFeatured: true },
    },
    // Upcoming shows one line each, 20 a page at /?page=N#next-shows with the count above, then a link to every date, as before.
    {
      type: "gig-upcoming",
      props: {
        heading: "Next shows",
        limit: 20,
        showSupport: false,
        paged: true,
        pageParam: "page",
        anchor: "next-shows",
        moreLink: "/tour-dates",
        moreLabel: "All tour dates",
        layout: "line",
        pagerAt: "above",
        showSummary: true,
        noun: "shows",
        emptyText: "No upcoming shows at the moment — check back soon.",
      },
    },
    // Every past show on today's date, by year; hidden on days with none.
    { type: "gig-on-this-day", props: { heading: "On this day", limit: 20, layout: "years" } },
    // Picked videos, else the newest three, with "All videos →" beside the heading, as before.
    {
      type: "video-picks",
      props: { heading: "Videos", picks: "", count: 3, showDates: true, showDescriptions: true, moreLink: "/videos", moreLabel: "All videos" },
    },
    {
      type: "call-to-action",
      props: {
        heading: "Join the Rocking Humdingers Club",
        text: "News, tour dates, presale codes and exclusive content — straight to your inbox. Free to join.",
        label: "Sign up",
        link: "/rocking-humdingers-club/join",
        frame: "box",
      },
    },
  ];
}

/** An inner Page the build makes at its old address. */
export type PageSpec = { path: string; title: string; components: ComponentSpec[]; hideFromSearch?: boolean };
/** A Detail layout the build makes: for one Content type (and tag), at its old URL pattern. */
export type LayoutSpec = { contentType: ContentType; tag?: string; pattern: string; title: string; components: ComponentSpec[] };

/** An inner Page's banner: the old banner photo washed in the section's colour, with the section's name. */
const banner = (image: string, heading: string, headingLevel: "1" | "none" = "1"): ComponentSpec => ({
  type: "hero-banner",
  props: { image, heading, headingLevel, height: "short", showSocial: true },
});
const BREADCRUMBS: ComponentSpec = { type: "breadcrumbs", props: { homeLabel: "Home", showBack: true } };
const BACK: ComponentSpec = { type: "back-link", props: { label: "Back" } };

/** News (#89): the news, 10 a page at ?page=N; the first page led by its newest posts in columns, the rest in rows. Live reviews and club articles list elsewhere. */
function news(images: { banner: string }): PageSpec {
  return {
    path: "/news",
    title: "News",
    components: [
      banner(images.banner, "News"),
      BREADCRUMBS,
      {
        type: "news-list",
        props: {
          pageSize: 10,
          leaveOut: "live review, club",
          layout: "rows",
          leadingPosts: 5,
          showAuthor: true,
          bylineFirst: true,
          pageParam: "page",
          showSummary: true,
          noun: "posts",
          emptyText: "No news posted yet.",
        },
      },
    ],
  };
}

/** Tour dates (#88): every upcoming show, then past shows 20 a page and live reviews 10 a page, each paged in place as before. */
function tourDates(images: { banner: string }): PageSpec {
  return {
    path: "/tour-dates",
    title: "Tour dates",
    components: [
      banner(images.banner, "Tour dates"),
      BREADCRUMBS,
      {
        type: "gig-upcoming",
        props: { heading: "Upcoming shows", limit: 200, showSupport: false, layout: "line", emptyText: "No upcoming shows at the moment — check back soon." },
      },
      {
        type: "gig-archive",
        props: {
          heading: "Past shows",
          pageSize: 20,
          showFilters: false,
          pageParam: "page",
          anchor: "past-shows",
          layout: "line",
          pagerAt: "above",
          showSummary: true,
          noun: "shows",
          hideWhenEmpty: true,
        },
      },
      {
        type: "news-list",
        props: {
          heading: "Live reviews",
          pageSize: 10,
          tag: "live review",
          layout: "cards",
          showAuthor: true,
          bylineFirst: true,
          shortDates: true,
          pageParam: "reviews",
          anchor: "live-reviews",
          showSummary: true,
          noun: "articles",
          hideWhenEmpty: true,
        },
      },
    ],
  };
}

/** The old site's kinds of Release, in its order: each group's heading, and what one is called. */
const RELEASE_KINDS = ["album | Studio Albums | Studio Album", "single | Singles | Single", "ep | EPs | EP", "compilation | Compilations | Compilation"].join("\n");
const RELEASE_KIND_NAMES = ["album | Studio Album", "single | Single", "ep | EP", "compilation | Compilation"].join("\n");

/** Music (#90): every Release, grouped by kind as before, as compact cards; then the link to the songs. */
function music(images: { banner: string }): PageSpec {
  return {
    path: "/music",
    title: "Music",
    components: [
      banner(images.banner, "Music"),
      BREADCRUMBS,
      {
        type: "release-discography",
        props: {
          heading: "",
          layout: "compact",
          groups: RELEASE_KINDS,
          emptyText: "No releases added yet.",
          moreLink: "/music/songs",
          moreLabel: "All songs, A–Z",
        },
      },
    ],
  };
}

/** Songs & Lyrics (#90): every Song A to Z by letter; those with lyrics open them over the page, the rest are plain text. */
function songs(images: { banner: string }): PageSpec {
  return {
    path: "/music/songs",
    title: "Songs & Lyrics",
    components: [
      banner(images.banner, "Songs & Lyrics"),
      BREADCRUMBS,
      {
        type: "song-list",
        props: {
          heading: "",
          pageSize: 200,
          layout: "letters",
          intro: "{count} songs. Click any song with a ♫ to read the lyrics.",
          emptyText: "No songs added yet.",
          linkSongs: "with-lyrics",
          openLyrics: true,
        },
      },
    ],
  };
}

/** A gallery list as the old Photos and Videos pages had them: every gallery with something in it, in the hand-set order, as cards with three previews. */
const galleryCards = { heading: "", pageSize: 50, order: "hand-set", layout: "cards", showDates: false, hideEmpty: true, previews: 3 };

/** Photos (#91): every Photo gallery as a card, in the old order. */
function photos(images: { banner: string }): PageSpec {
  return {
    path: "/photos",
    title: "Photos",
    components: [banner(images.banner, "Photos"), BREADCRUMBS, { type: "photo-gallery-list", props: { ...galleryCards, emptyText: "No photos added yet." } }],
  };
}

/** Videos (#91): every Video gallery as a card, in the old order. */
function videos(images: { banner: string }): PageSpec {
  return {
    path: "/videos",
    title: "Videos",
    components: [
      banner(images.banner, "Videos"),
      BREADCRUMBS,
      { type: "video-gallery-list", props: { ...galleryCards, showDescriptions: false, emptyText: "No videos added yet." } },
    ],
  };
}

/** Where the club's Pages are, and where Fans join or sign in (by an emailed link: the old club's passwords are gone). */
const CLUB = "/rocking-humdingers-club";
const CLUB_NAME = "Rocking Humdingers Club";
const CLUB_JOIN = `${CLUB}/join`;
const CLUB_ACCOUNT = `${CLUB}/account`;

/**
 * The Rocking Humdingers Club (#92): join and log-in links (Your membership
 * once signed in), then the club's own articles, 10 a page in place at
 * ?page=N#articles. The club's own words go in the Rich text Component above
 * the links, empty (and so not shown) until Editors copy them across: the old
 * site kept them in its database.
 */
function club(images: { banner: string }): PageSpec {
  return {
    path: CLUB,
    title: CLUB_NAME,
    components: [
      banner(images.banner, CLUB_NAME),
      BREADCRUMBS,
      { type: "rich-text", props: { blocks: [] } },
      {
        type: "call-to-action",
        props: {
          heading: "",
          text: "",
          label: "Join the club — it's free",
          link: CLUB_JOIN,
          secondLabel: "Members: log in",
          secondLink: CLUB_JOIN,
          signedInText: "You're signed in to the club —",
          signedInLabel: "Your membership",
          signedInLink: CLUB_ACCOUNT,
          frame: "none",
        },
      },
      {
        type: "news-list",
        props: {
          heading: "Club member articles",
          pageSize: 10,
          tag: "club",
          layout: "rows",
          leadingPosts: 5,
          showAuthor: true,
          bylineFirst: true,
          pageParam: "page",
          anchor: "articles",
          showSummary: true,
          noun: "articles",
          hideWhenEmpty: true,
        },
      },
    ],
  };
}

/** Joining or signing in to the club: one form, as Fans get an emailed link either way. */
function clubJoin(images: { banner: string }): PageSpec {
  return {
    path: CLUB_JOIN,
    title: "Join the club",
    components: [
      banner(images.banner, CLUB_NAME),
      BREADCRUMBS,
      {
        type: "fan-club",
        props: {
          heading: "Join the club or log in",
          intro: "It's free to join, and members get presale codes for shows. Enter your email address and we'll send you a link to join, or to log in if you're already a member.",
          optInLabel: "Email me Undertones news and announcements",
        },
      },
    ],
  };
}

/** A Fan's own page: their membership card, presale codes, inviting a friend, and signing out. */
function clubAccount(images: { banner: string }): PageSpec {
  return {
    path: CLUB_ACCOUNT,
    title: "Your membership",
    components: [
      banner(images.banner, CLUB_NAME),
      BREADCRUMBS,
      { type: "membership-card", props: { heading: "Your membership card", signInPage: CLUB_JOIN } },
      { type: "presale-codes", props: { heading: "Presale codes", signInPage: CLUB_JOIN } },
      { type: "fan-invite", props: { heading: "Invite a friend", signInPage: CLUB_JOIN } },
    ],
  };
}

/** The old contact form's reasons, each with its hint, in its order. */
const CONTACT_REASONS: [string, string][] = [
  ["Bookings & live shows", "Promoters, festivals and events wanting to book the band."],
  ["Press & interviews", "Journalists, radio, TV and podcasts."],
  ["Licensing", "Using the band's music, photos or footage."],
  ["Rocking Humdingers Club help", "Problems joining, logging in or with presales."],
  ["Website feedback", "Something not working, or an idea for the site."],
  ["Your personal data", "Ask for a copy of your data, or for it to be corrected or deleted."],
  ["Something else", "Anything that doesn't fit above."],
];

/**
 * Contact (#92): the old form's questions, the organisation only for
 * bookings, press and licensing, the event only for bookings. As before, no
 * reason goes to an email address: messages are kept under Enquiries.
 */
function contact(images: { banner: string }): PageSpec {
  const reason = "What's it about?";
  return {
    path: "/contact",
    title: "Contact",
    components: [
      banner(images.banner, "Contact"),
      BREADCRUMBS,
      {
        type: "enquiry-form",
        props: {
          heading: "",
          intro: "Choose what your message is about and we'll make sure it reaches the right person.",
          formName: "Contact",
          fields: [
            `${reason} | choice: ${CONTACT_REASONS.map(([name]) => name).join(", ")} | required`,
            "Your name | text | required",
            "Your email | reply email",
            `Organisation or publication | text: 2 to 100 | required | when ${reason} is Bookings & live shows, Press & interviews, Licensing`,
            `Event date and place | text | | when ${reason} is Bookings & live shows`,
            "Your message | long text: 20 to 5000 | required",
          ].join("\n"),
          hints: CONTACT_REASONS.map(([name, hint]) => `${name} | ${hint}`).join("\n"),
          choosePrompt: "Choose a reason…",
          privacyText: "We'll only use your details to deal with your message. See our [privacy policy](/privacy).",
          // No address yet: the old site's went to a mailbox Midnight Mango sets at launch (#35).
          sendTo: "",
          inboxOnly: true,
          submitLabel: "Send message",
          thanks: "Thanks — your message has been sent.",
        },
      },
    ],
  };
}

/** The press kit's address, as on the old site. */
const PRESS_KIT = "/press-kit";

/**
 * Press kit (#92): the old page's downloads (logo pack, one-sheet), press
 * photos that download when clicked, with captions and credits, and press
 * enquiries by email (the address LL gave, Dec 12). Kept out of search engines, as before. The files are added in
 * the admin (Downloads box, Artist profile press photos): until then it says
 * press material is coming.
 */
function pressKit(images: { banner: string }): PageSpec {
  return {
    path: PRESS_KIT,
    title: "Press kit",
    hideFromSearch: true,
    components: [
      banner(images.banner, "Press kit"),
      BREADCRUMBS,
      { type: "downloads", props: { heading: "Downloads", file1: "", label1: "Download logo pack", file2: "", label2: "Download press one-sheet (PDF)", file3: "", label3: "" } },
      {
        type: "press-photos",
        props: {
          heading: "Press photos",
          intro: "Full-size images — click a photo to download it. Please credit the photographer where shown.",
          layout: "photo",
          showCaptions: true,
          ratio: "4:3",
          emptyText: "Press material coming soon.",
        },
      },
      {
        type: "rich-text",
        props: {
          blocks: [
            { type: "heading", level: 2, text: "Press enquiries" },
            { type: "paragraph", text: "For interviews and press requests, email [news@theundertones.com](mailto:news@theundertones.com)." },
          ],
          width: "content",
        },
      },
    ],
  };
}

/**
 * Search (#92): the old results, grouped by kind with the old group names,
 * up to 20 each; kept out of search engines, as before.
 */
function search(images: { banner: string }): PageSpec {
  return {
    path: "/search",
    title: "Search",
    hideFromSearch: true,
    components: [
      banner(images.banner, "Search"),
      BREADCRUMBS,
      {
        type: "site-search",
        props: {
          heading: "",
          pageSize: "20",
          aboutPage: "",
          label: "Search the site",
          hideLabel: true,
          placeholder: "Songs, shows, news…",
          emptyText: "Nothing found for “{query}”. Try fewer or different words.",
          layout: "groups",
          groupNames: [
            "news | News",
            "club | Rocking Humdingers Club",
            "live review | Live review",
            "release | Release",
            "song | Song",
            "gig | Show",
            "photo-gallery | Photo album",
            "video-gallery | Video",
          ].join("\n"),
          // Shows have no page of their own: as before, they link to the tour dates.
          listPages: "gig | /tour-dates",
        },
      },
    ],
  };
}

/**
 * Terms of use (#92): the old wording isn't in the old site's source (Editors
 * wrote it in its CMS), so it starts as the old page's own words for an
 * empty page, for Editors to replace. Privacy is the generated /privacy.
 */
function terms(images: { banner: string }): PageSpec {
  return {
    path: "/terms",
    title: "Terms of use",
    components: [
      banner(images.banner, "Terms of use"),
      BREADCRUMBS,
      { type: "rich-text", props: { blocks: [{ type: "paragraph", text: "This page hasn't been written yet." }], width: "content" } },
    ],
  };
}

/** Page not found (#92): shown, with a 404, at any address with nothing there; as the old one, with links on. */
function notFound(images: { banner: string }): PageSpec {
  return {
    path: "/not-found",
    title: "Page not found",
    hideFromSearch: true,
    components: [
      banner(images.banner, "Page not found"),
      BREADCRUMBS,
      {
        type: "rich-text",
        props: {
          blocks: [
            { type: "paragraph", text: "Sorry — that page doesn't exist, or it has moved." },
            { type: "paragraph", text: "[Home →](/)  [Latest news →](/news)  [Tour dates →](/tour-dates)" },
          ],
          width: "content",
        },
      },
    ],
  };
}

/** The inner Pages the build makes, in build order. */
export function undertonesPages(images: { banner: string }): PageSpec[] {
  return [news(images), tourDates(images), music(images), songs(images), photos(images), videos(images), club(images), clubJoin(images), clubAccount(images), contact(images), pressKit(images), search(images), terms(images), notFound(images)];
}

/** An article (news post, live review, club article): byline above the title, the cover, the words, then Back. */
const article = (images: { banner: string }, section: string): ComponentSpec[] => [
  banner(images.banner, section, "none"),
  BREADCRUMBS,
  { type: "news-post-header", props: { showDate: true, showTags: false, showAuthor: true, bylineFirst: true } },
  { type: "news-post-cover", props: { width: "beside" } },
  { type: "news-post-body", props: { showSummary: false } },
  BACK,
];

/** A Release: kind, year and label above the title; the artwork beside the players and tracklist; the story, credits, then Back. */
const release = (images: { banner: string }): ComponentSpec[] => [
  banner(images.banner, "Music", "none"),
  BREADCRUMBS,
  { type: "release-header", props: { showLabel: true, metaFirst: true, typeNames: RELEASE_KIND_NAMES } },
  {
    type: "columns",
    props: { count: "2", widths: "fit-first" },
    slots: [
      [{ type: "release-artwork", props: { width: "square" } }],
      [
        { type: "release-links", props: { layout: "players", playersLabel: "Listen on" } },
        { type: "release-tracklist", props: { heading: "Tracklist", showLyrics: false, showNumbers: true, showLengths: false, linkSongs: "with-lyrics" } },
      ],
    ],
  },
  { type: "release-story", props: { heading: "The story behind the record" } },
  { type: "release-credits", props: { heading: "Credits" } },
  BACK,
];

/** A Song: who wrote it above a rule, the title, its notes, its lyrics, then Back. Every Song has a page, lyrics or not. */
const song = (images: { banner: string }): ComponentSpec[] => [
  banner(images.banner, "Music", "none"),
  BREADCRUMBS,
  { type: "song-header", props: { showWriters: true, writersFirst: true } },
  { type: "song-notes", props: { heading: "" } },
  { type: "song-lyrics", props: { heading: "Lyrics" } },
  BACK,
];

/** A Photo gallery: how many photos above the title, its description, the photos in rows (captions over them) opening in a lightbox with a strip of small photos, then Back. */
const photoGallery = (images: { banner: string }): ComponentSpec[] => [
  banner(images.banner, "Photos", "none"),
  BREADCRUMBS,
  { type: "photo-gallery-header", props: { showCount: true, showDescription: true, showDate: false, metaFirst: true } },
  { type: "photo-gallery", props: { gallery: "", heading: "", layout: "rows", lightbox: true, showCaptions: true, captionsOver: true, lightboxThumbnails: true, emptyText: "No photos in this album yet." } },
  BACK,
];

/** A Video gallery: how many videos above the title, its description, the videos as posters playing in a pop-up, then Back. */
const videoGallery = (images: { banner: string }): ComponentSpec[] => [
  banner(images.banner, "Videos", "none"),
  BREADCRUMBS,
  { type: "video-gallery-header", props: { showCount: true, showDescription: true, showDate: false, metaFirst: true } },
  { type: "video-gallery", props: { gallery: "", heading: "", layout: "posters", showDescriptions: true, showDates: true, emptyText: "No videos in this section yet." } },
  BACK,
];

/** The Detail layouts the build makes, in build order. */
export function undertonesLayouts(images: { banner: string }): LayoutSpec[] {
  return [
    { contentType: "news", pattern: "/news/{slug}", title: "News post", components: article(images, "News") },
    { contentType: "news", tag: "live review", pattern: "/tour-dates/reviews/{slug}", title: "Live review", components: article(images, "Tour dates") },
    { contentType: "news", tag: "club", pattern: `${CLUB}/{slug}`, title: "Club article", components: article(images, CLUB_NAME) },
    { contentType: "release", pattern: "/music/{slug}", title: "Release", components: release(images) },
    { contentType: "song", pattern: "/music/songs/{slug}", title: "Song", components: song(images) },
    { contentType: "photo-gallery", pattern: "/photos/{slug}", title: "Photo gallery", components: photoGallery(images) },
    { contentType: "video-gallery", pattern: "/videos/{slug}", title: "Video gallery", components: videoGallery(images) },
  ];
}

/**
 * The old site's addresses that no Page or Content item answers at (project
 * files undertones/old-urls.md): its own next.config redirects, then the
 * Squarespace site's before it. Last, any other one-part address that is a
 * Song's URL name goes to that Song, as the old Squarespace song pages did.
 */
export const UNDERTONES_REDIRECTS = `# The old site's redirects
/gallery | /photos
/gallery/{slug} | /photos/{slug}
/merch | https://the-undertones.tmstor.es
/about | /
/about/* | /
/the-band | /
/the-band/* | /
/tour-dates/{slug} | /tour-dates
/articles/{slug} | news
/video-thumbnail/{id} | /_video-thumbnail/{id}
# The old club's account pages: Fans join and log in by an emailed link now
${["login", "forgot-password", "reset-password", "verify"].map((old) => `${CLUB}/${old} | ${CLUB_JOIN}`).join("\n")}
${CLUB}/account/* | ${CLUB_ACCOUNT}
# The Squarespace site's pages
/home | /
/test-2 | /
/test-rows | /
/news-archive | /news
/stories-1 | /news
/discography | /music
/current-releases | /music
/digital-releases | /music
/historical-lp-releases | /music
/historical-single-releases | /music
/miscellaneous-releases | /music
/lyrics | /music/songs
/historical-live-shows | /tour-dates
/tv-radio | /videos/tv-appearances
/memorabilia | /photos
# Squarespace song pages whose Songs have another URL name now
/bye-bye-baby-blue-lp | /music/songs/bye-bye-baby-blue
/bye-bye-baby-blue-lp-12 | /music/songs/bye-bye-baby-blue
/got-to-have-you-back-1 | /music/songs/got-to-have-you-back
/more-songs-about-chocolate-girls | /music/songs/more-songs-about-chocolate-and-girls
/smarter-than-you | /music/songs/smarter-than-u
/youve-got-my-number | /music/songs/youve-got-my-number-why-dont-you-use-it
# Every other Squarespace song page kept its Song's name
/{slug} | song`;

/** Film grain over the whole Page, as on the old site: SVG noise, faint. */
const GRAIN =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='200' height='200'%3E%3Cfilter id='n'%3E%3CfeTurbulence type='fractalNoise' baseFrequency='.85' numOctaves='3' stitchTiles='stitch'/%3E%3C/filter%3E%3Crect width='100%25' height='100%25' filter='url(%23n)'/%3E%3C/svg%3E";

/**
 * Customer CSS: only looks the Theme tokens and Component settings can't
 * give yet. Each block names what it styles; candidates for new tokens or
 * settings are listed in the #85 PR.
 */
export const UNDERTONES_CSS = `/* The Undertones: customer CSS (Band CMS #85). Colours and fonts come from the Theme. */

/* Film grain */
body::before {
  content: "";
  position: fixed;
  inset: 0;
  z-index: 60;
  pointer-events: none;
  opacity: 0.05;
  mix-blend-mode: overlay;
  background-image: url("${GRAIN}");
}
h1, h2, h3, h4 { letter-spacing: 0.02em; }
:focus-visible { outline-color: var(--bc-color-primary); outline-offset: 3px; }

/* Skip link */
.bc-skip-link {
  position: fixed;
  z-index: 70;
  border-radius: var(--bc-radius);
  background: var(--bc-color-primary);
  color: var(--bc-color-on-primary);
  padding: 8px 16px;
}

/* Announcement bar */
.c-announcement-bar {
  border-bottom: 1px solid var(--bc-color-primary);
  background: #000;
  color: var(--bc-color-primary);
  font-size: 14px;
  text-align: start;
}
.c-announcement-bar__message {
  max-width: var(--bc-content-width);
  margin-inline: auto;
  font-family: var(--bc-font-heading);
  text-transform: uppercase;
  letter-spacing: 0.025em;
}
.c-announcement-bar__link {
  font-family: var(--bc-font-body);
  font-size: 12px;
  font-weight: 400;
  text-transform: none;
}

/* Header */
.c-header { background: var(--bc-color-background); }
.c-header__inner { padding-block: 16px; }
@media (min-width: 64em) { .c-header__inner { padding-inline: 40px; } }
.c-header__logo { height: 27px; max-height: none; }
@media (min-width: 40em) { .c-header__logo { height: 36px; } }
.c-header__links { gap: 8px 20px; }
.c-header__link {
  color: var(--bc-color-muted-text);
  font-size: 14px;
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.025em;
  text-decoration: none;
  text-underline-offset: 8px;
  text-decoration-thickness: 4px;
}
.c-header__link:hover { color: var(--bc-color-primary); text-decoration: underline; text-decoration-color: #fff; }
.c-header__link[aria-current="page"] { color: var(--bc-color-text); font-weight: 700; text-decoration: underline; text-decoration-color: rgb(255 255 255 / 0.6); }
.c-header__item--shop .c-header__link { padding-inline: 0; background: none; color: var(--bc-color-muted-text); }
.c-header__toggle {
  min-width: 44px;
  border: 2px solid rgb(212 212 208 / 0.4);
  color: var(--bc-color-text);
  font-size: 14px;
  font-weight: 700;
  text-transform: uppercase;
}
@media (max-width: 47.99em) {
  .c-header__nav--full-screen [aria-expanded="true"] + .c-header__links { background: #000; gap: 8px; }
  .c-header__nav--full-screen [aria-expanded="true"] + .c-header__links .c-header__link {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 4px 12px;
    border-inline-start: 4px solid var(--bc-color-primary);
    color: var(--bc-color-heading);
    font-family: var(--bc-font-heading);
    font-size: 30px;
    font-weight: 400;
  }
  .c-header__nav--full-screen [aria-expanded="true"] + .c-header__links .c-header__link[aria-current="page"] { background: color-mix(in srgb, var(--bc-color-primary) 20%, transparent); text-decoration: none; }
}

/* Footer: small print and social icons on one row, links below */
.c-footer {
  margin-block-start: 0;
  border-top: 2px solid rgb(212 212 208 / 0.4);
  background: var(--bc-color-background);
  color: var(--bc-color-muted-text);
  font-size: 14px;
}
.c-footer__inner {
  grid-template-columns: 1fr auto;
  grid-template-areas: "text social" "nav nav";
  align-items: center;
  justify-items: stretch;
  padding: 40px 24px;
  text-align: start;
}
.c-footer__text { grid-area: text; text-transform: uppercase; letter-spacing: 0.025em; }
.c-footer .c-social-icons { grid-area: social; }
.c-footer__nav { grid-area: nav; margin-top: 8px; padding-top: 16px; border-top: 1px solid rgb(212 212 208 / 0.15); }
.c-footer__links { justify-content: flex-end; }
.c-footer__link { color: var(--bc-color-muted-text); font-size: 12px; text-transform: uppercase; letter-spacing: 0.025em; text-decoration: none; }
.c-footer__link:hover { color: var(--bc-color-text); text-decoration: underline; }
.c-footer .c-social-icons__link {
  border: 2px solid rgb(212 212 208 / 0.3);
  border-radius: 50%;
  color: var(--bc-color-muted-text);
  transition: transform 0.2s, color 0.2s;
}
.c-footer .c-social-icons__link:hover { color: var(--bc-color-primary); border-color: var(--bc-color-primary); transform: rotate(-6deg); }
@media (max-width: 39.99em) {
  .c-footer__inner { grid-template-columns: 1fr; grid-template-areas: "text" "social" "nav"; }
}

/* Page banner: a short Hero banner at the top of inner Pages */
.c-hero-banner--short {
  min-height: 144px;
  border-top: 1px solid var(--bc-color-primary);
  background: var(--bc-color-surface);
}
@media (min-width: 40em) { .c-hero-banner--short { min-height: 176px; } }
@media (min-width: 48em) { .c-hero-banner--short { min-height: 192px; } }
.c-hero-banner--short .c-hero-banner__image { object-position: top; filter: grayscale(1) contrast(1.25); }
.c-hero-banner--short::before,
.c-hero-banner--short::after { content: ""; position: absolute; inset: 0; z-index: 1; }
.c-hero-banner--short::before { background: var(--bc-color-primary); mix-blend-mode: multiply; }
.c-hero-banner--short::after { background: linear-gradient(to top, #000 0%, rgb(0 0 0 / 0.4) 30%, rgb(11 11 12 / 0.5) 100%); }
.c-hero-banner--short .c-hero-banner__panel {
  z-index: 2;
  width: 100%;
  max-width: var(--bc-content-width);
  margin: 0 auto 24px;
  padding: 0 24px;
  background: none;
}
.c-hero-banner--short .c-hero-banner__heading {
  justify-self: start;
  padding: 2px 8px;
  border: 2px solid #0b0b0c;
  background: #d4d4d0;
  color: #0b0b0c;
  font-size: 24px;
  transform: rotate(-2deg);
}
@media (min-width: 40em) { .c-hero-banner--short .c-hero-banner__heading { font-size: 30px; } }
@media (min-width: 48em) { .c-hero-banner--short .c-hero-banner__heading { font-size: 36px; } }

/* Section headings */
.c-section { padding-block: 48px; }
.c-section + .c-section .c-section__inner { border-top: 1px solid rgb(212 212 208 / 0.15); padding-top: 48px; }
.c-section__heading {
  display: inline-block;
  justify-self: start;
  margin-bottom: 24px;
  padding-bottom: 4px;
  border-bottom: 4px solid rgb(163 163 160 / 0.6);
  font-size: 24px;
}

/* Buttons */
.bc-button {
  padding: 8px 20px;
  font-family: var(--bc-font-heading);
  font-weight: 400;
  text-transform: uppercase;
  letter-spacing: 0.025em;
}
.bc-button:hover { background: transparent; color: var(--bc-color-primary); }

/* Paging bar */
.bc-pager { max-width: var(--bc-content-width); font-size: 12px; text-transform: uppercase; letter-spacing: 0.025em; }
.bc-pager ul { justify-content: flex-end; }
.bc-pager a {
  min-width: 28px;
  min-height: 28px;
  padding: 4px 8px;
  border: 1px solid rgb(212 212 208 / 0.3);
  border-radius: var(--bc-radius);
  color: var(--bc-color-text);
  text-decoration: none;
}
.bc-pager a:hover { border-color: var(--bc-color-primary); color: var(--bc-color-primary); }
.bc-pager a[aria-current="page"] { border-color: var(--bc-color-primary); background: var(--bc-color-primary); color: var(--bc-color-on-primary); }

/* Home hero (#82): gold line above (outside the picture, so none of it is hidden), social icons as on the old site */
.c-hero-banner--photo { box-sizing: content-box; border-top: 1px solid var(--bc-color-primary); }
.c-hero-banner__social { top: 12px; right: 24px; }
@media (min-width: 64em) { .c-hero-banner__social { right: 40px; } }
.c-hero-banner__icons { gap: 6px; }
.c-hero-banner__icons__link {
  border-color: rgb(255 255 255 / 0.7);
  background: rgb(0 0 0 / 0.55);
  color: #fff;
  transition: transform 0.15s, background-color 0.15s, border-color 0.15s;
}
.c-hero-banner__icons__link:hover { background: var(--bc-color-primary); border-color: var(--bc-color-primary); color: var(--bc-color-on-primary); transform: rotate(-6deg); }
@media (min-width: 80em) {
  .c-hero-banner__icons__link { min-width: 36px; min-height: 36px; }
  .c-hero-banner__icons__icon { width: 18px; height: 18px; }
}

/* Section colours (#86): each section's Pages, header and footer included, take its old colour in place of the gold.
   All read at 4.5:1 or more on the surface colour and under black text, so links need no lighter shade. Home keeps the gold. */
[data-section="news"] { --bc-color-primary: #dc593e; --bc-color-link: #dc593e; }
[data-section="tour-dates"] { --bc-color-primary: #cb58a5; --bc-color-link: #cb58a5; }
[data-section="music"] { --bc-color-primary: #8b72e7; --bc-color-link: #8b72e7; }
[data-section="videos"] { --bc-color-primary: #0c93d4; --bc-color-link: #0c93d4; }
[data-section="photos"] { --bc-color-primary: #199d95; --bc-color-link: #199d95; }
[data-section="rocking-humdingers-club"] { --bc-color-primary: #549f25; --bc-color-link: #549f25; }
[data-section="press-kit"] { --bc-color-primary: #ca8a04; --bc-color-link: #ca8a04; }
[data-section="contact"],
[data-section="privacy"],
[data-section="cookies"],
[data-section="accessibility"],
[data-section="terms"] { --bc-color-primary: #8a94a6; --bc-color-link: #8a94a6; }

/* Sections (#87, #88): each list in the content column, 48px above and below, a faint line between them;
   72px above the first under the home hero, 32px under breadcrumbs. */
:is(.c-news-latest, .c-news-list, .c-gig-upcoming, .c-gig-archive, .c-gig-on-this-day, .c-video-picks, .c-call-to-action) { max-width: var(--bc-content-width); margin: 0 auto; padding: 48px 24px; scroll-margin-top: 16px; }
:is(.c-news-latest, .c-news-list, .c-gig-upcoming, .c-gig-archive, .c-gig-on-this-day, .c-video-picks, .c-call-to-action) + :is(.c-news-latest, .c-news-list, .c-gig-upcoming, .c-gig-archive, .c-gig-on-this-day, .c-video-picks, .c-call-to-action) {
  border-top: 1px solid color-mix(in srgb, var(--bc-color-text) 15%, transparent);
}
.c-hero-banner + :not(.c-breadcrumbs) { padding-top: 72px; }
.c-breadcrumbs + * { padding-top: 32px; }
/* List headings as the Section heading above */
.c-news-list__heading,
.c-gig-archive__heading,
.c-news-latest__heading,
.c-gig-upcoming__heading,
.c-gig-on-this-day__heading,
.c-video-picks__heading {
  display: inline-block;
  margin: 0 0 24px;
  padding-bottom: 4px;
  border-bottom: 4px solid color-mix(in srgb, var(--bc-color-muted-text) 60%, transparent);
  font-size: 24px;
}
.c-video-picks__head { margin-bottom: 0; }

/* Shows: one line each, faint rule under, the count and page links above; past shows muted */
:is(.c-gig-upcoming, .c-gig-archive, .c-news-list) .bc-pager { max-width: none; margin: 0 0 16px; padding: 0; }
:is(.c-gig-upcoming, .c-gig-archive) :is(.c-gig-upcoming__items--line, .c-gig-archive__items--line) { gap: 12px; }
:is(.c-gig-upcoming__items--line .c-gig-upcoming__item, .c-gig-archive__items--line .c-gig-archive__item) {
  padding-block: 0 12px;
  border-bottom: 1px solid color-mix(in srgb, var(--bc-color-text) 10%, transparent);
}
.c-gig-archive__items--line { color: var(--bc-color-muted-text); }
:is(.c-gig-upcoming__status, .c-gig-archive__status) { font-weight: 400; }
.c-gig-upcoming__tickets { color: var(--bc-color-link); text-decoration: none; }
.c-gig-upcoming__tickets:hover { text-decoration: underline; }
.c-gig-upcoming__empty { color: var(--bc-color-muted-text); }
.c-gig-upcoming__more { margin: 16px 0 0; }
.c-gig-upcoming__more a { text-decoration: none; }
.c-gig-upcoming__more a:hover { text-decoration: underline; }

/* Live reviews: two columns of cards from tablets, the count above, page links centred below */
.c-news-list .bc-list-summary { margin: -12px 0 24px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.025em; }
.c-news-list > .bc-pager { margin: 40px 0 0; }
.c-news-list > .bc-pager ul { justify-content: center; }
.c-news-list--cards .c-news-list__items { display: grid; gap: 24px 40px; }
@media (min-width: 48em) { .c-news-list--cards .c-news-list__items { grid-template-columns: 1fr 1fr; } }
.c-news-list--cards .c-news-list__item { padding-bottom: 16px; border-bottom: 1px solid color-mix(in srgb, var(--bc-color-text) 40%, transparent); }
.c-news-list--cards .c-news-list__cover {
  width: 100%;
  aspect-ratio: 16 / 9;
  margin-bottom: 12px;
  object-fit: cover;
  border: 1px solid color-mix(in srgb, var(--bc-color-text) 30%, transparent);
  border-radius: 6px;
}
.c-news-list__date { margin: 0; color: var(--bc-color-muted-text); font-size: 12px; text-transform: uppercase; letter-spacing: 0.025em; }
.c-news-list__title { margin: 4px 0 0; font-family: var(--bc-font-body); font-size: 18px; text-transform: none; letter-spacing: 0; }
@media (min-width: 40em) { .c-news-list__title { font-size: 20px; } }
.c-news-list--cards .c-news-list__cover { transition: transform 0.2s; }
.c-news-list--cards .c-news-list__item:hover .c-news-list__cover { transform: scale(1.03); }
.c-news-list__title a { color: var(--bc-color-heading); text-decoration: none; }
.c-news-list__title a:hover { color: var(--bc-color-primary); }
.c-news-list__summary { margin: 8px 0 0; color: var(--bc-color-muted-text); font-size: 14px; }

/* News: the newest posts in three columns, unframed with a rule below each, then rows with a small cover */
.c-news-list__lead { gap: 32px; margin-bottom: 40px; }
.c-news-list__column { gap: 32px; }
@media (min-width: 48em) { .c-news-list__column { align-self: stretch; justify-content: space-between; } }
.c-news-list__lead .c-news-list__item, .c-news-list--rows .c-news-list__items > .c-news-list__item { border-bottom: 1px solid color-mix(in srgb, var(--bc-color-text) 40%, transparent); }
.c-news-list__lead .c-news-list__item { padding-bottom: 20px; }
.c-news-list__lead .c-news-list__title { margin: 8px 0 12px; font-size: 20px; font-weight: 500; }
.c-news-list__lead .c-news-list__cover { margin: 0 0 12px; }
@media (min-width: 48em) {
  .c-news-list__lead .c-news-list__title { font-size: 24px; }
  .c-news-list__lead .c-news-list__summary { font-size: 16px; }
}
.c-news-list--rows .c-news-list__items { gap: 24px; }
.c-news-list--rows .c-news-list__items > .c-news-list__item { padding-bottom: 24px; }
.c-news-list--rows .c-news-list__items > .c-news-list__item > article { gap: 16px; }
.c-news-list__thumb { border: 1px solid color-mix(in srgb, var(--bc-color-text) 30%, transparent); border-radius: 6px; }
.c-news-list__thumb img { transition: transform 0.2s; }
.c-news-list--rows .c-news-list__items > .c-news-list__item:hover .c-news-list__thumb img { transform: scale(1.03); }
@media (min-width: 40em) {
  .c-news-list--rows .c-news-list__items > .c-news-list__item > article { gap: 24px; }
  .c-news-list--rows .c-news-list__summary { font-size: 16px; }
}

/* Breadcrumbs: links as paper patches, each tilted its own way; Back on the right */
.c-breadcrumbs { margin-top: 20px; margin-bottom: 0; padding-inline: 24px; }
.c-breadcrumbs__trail { gap: 8px; align-items: center; }
.c-breadcrumbs__item + .c-breadcrumbs__item::before { margin-inline-end: 8px; color: var(--bc-color-text); }
.c-breadcrumbs__link {
  display: inline-block;
  padding: 2px 6px;
  border: 2px solid #fff;
  background: var(--bc-color-primary);
  color: var(--bc-color-on-primary);
  font-family: var(--bc-font-heading);
  font-size: 12px;
  text-transform: uppercase;
  text-decoration: none;
  transform: rotate(-2deg);
}
.c-breadcrumbs__item:nth-child(2) .c-breadcrumbs__link { transform: rotate(1.5deg); }
.c-breadcrumbs__item:nth-child(3) .c-breadcrumbs__link { transform: rotate(-1deg); }
.c-breadcrumbs__item:nth-child(4) .c-breadcrumbs__link { transform: rotate(2deg); }
.c-breadcrumbs__link:hover { background: #fff; }
.c-breadcrumbs__current { font-size: 12px; text-transform: uppercase; }
.c-breadcrumbs__back, .c-back-link a { color: var(--bc-color-link); font-size: 14px; text-transform: uppercase; text-decoration: none; }
.c-breadcrumbs__back:hover, .c-back-link a:hover { text-decoration: underline; }

/* Articles (live reviews, news, club): byline, a rule, the title; cover floated right from phones up; Back after a rule */
.c-news-post-header, .c-news-post-body, .c-back-link { max-width: var(--bc-content-width); padding-inline: 24px; }
.c-news-post-cover--beside img { border: 1px solid color-mix(in srgb, var(--bc-color-text) 30%, transparent); border-radius: 8px; }
/* Press kit (#92): photos three across on wide screens, framed like news covers. */
@media (min-width: 64rem) { .c-press-photos__items { grid-template-columns: repeat(3, 1fr); } }
.c-press-photos__item img { border: 1px solid color-mix(in srgb, var(--bc-color-text) 30%, transparent); border-radius: 8px; }
.c-news-post-header { margin: 0 auto; padding-top: 32px; }
.c-news-post-header--byline-first .c-news-post-header__date {
  margin: 0;
  padding-bottom: 16px;
  border-bottom: 2px solid color-mix(in srgb, var(--bc-color-text) 40%, transparent);
  color: var(--bc-color-muted-text);
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.025em;
}
.c-news-post-header h1 { margin: 24px 0; font-size: 30px; letter-spacing: 0.025em; }
@media (min-width: 48em) { .c-news-post-header h1 { font-size: 36px; } }
.c-back-link { max-width: calc(var(--bc-content-width) - 48px); margin: 40px auto 48px; padding-inline: 0; }
.c-back-link { padding-top: 24px; border-top: 2px solid color-mix(in srgb, var(--bc-color-text) 40%, transparent); }

/* Music (#90): each kind of Release a Section of compact cards; then the songs link in a Section of its own */
.c-release-discography { max-width: var(--bc-content-width); margin: 0 auto; padding: 0 24px; }
.c-release-discography__group, .c-release-discography__more { margin: 0; padding: 48px 0; }
.c-release-discography__group + .c-release-discography__group, .c-release-discography__more { border-top: 1px solid color-mix(in srgb, var(--bc-color-text) 15%, transparent); }
.c-breadcrumbs + .c-release-discography { padding-top: 0; }
.c-breadcrumbs + .c-release-discography .c-release-discography__group:first-of-type { padding-top: 32px; }
.c-release-discography__group-heading {
  display: inline-block;
  margin: 0 0 24px;
  padding-bottom: 4px;
  border-bottom: 4px solid color-mix(in srgb, var(--bc-color-muted-text) 60%, transparent);
  font-size: 24px;
}
.c-release-discography--compact .c-release-discography__items { gap: 12px; grid-template-columns: 1fr; }
@media (min-width: 40em) { .c-release-discography--compact .c-release-discography__items { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (min-width: 64em) { .c-release-discography--compact .c-release-discography__items { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
.c-release-discography--compact .c-release-discography__item { gap: 16px; padding: 12px; border-radius: 8px; transition: border-color 0.15s; }
.c-release-discography--compact .c-release-discography__item:hover { border-color: var(--bc-color-primary); }
.c-release-discography--compact .c-release-discography__artwork { width: 120px; height: 120px; border-radius: 4px; }
.c-release-discography--compact .c-release-discography__meta { margin: 0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.025em; overflow-wrap: anywhere; }
.c-release-discography--compact .c-release-discography__title { margin: 0; overflow: hidden; font-size: 16px; letter-spacing: 0.025em; text-overflow: ellipsis; white-space: nowrap; }
.c-release-discography--compact .c-release-discography__title a { color: var(--bc-color-heading); text-decoration: none; }
.c-release-discography--compact .c-release-discography__item:hover .c-release-discography__title a { color: var(--bc-color-primary); }
.c-release-discography__more a { text-decoration: none; }
.c-release-discography__more a:hover { text-decoration: underline; }

/* A Release: kind, year and label above a rule, the title; artwork beside players and tracklist; story and credits as Sections */
.c-release-header, .c-release-story, .c-release-credits { max-width: var(--bc-content-width); margin: 0 auto; padding-inline: 24px; }
.c-release-header { padding-top: 32px; }
.c-release-header--meta-first .c-release-header__meta {
  margin: 0;
  padding-bottom: 16px;
  border-bottom: 2px solid color-mix(in srgb, var(--bc-color-text) 40%, transparent);
  color: var(--bc-color-muted-text);
  font-size: 12px;
  font-weight: 400;
  text-transform: uppercase;
  letter-spacing: 0.025em;
}
.c-release-header h1 { margin: 24px 0; font-size: 30px; letter-spacing: 0.025em; }
@media (min-width: 48em) { .c-release-header h1 { font-size: 36px; } }
.c-columns--fit-first { margin: 0 auto; padding-inline: 24px; gap: 32px; }
.c-release-artwork--square img { width: 240px; border: 1px solid color-mix(in srgb, var(--bc-color-text) 30%, transparent); border-radius: 8px; }
.c-columns .c-release-links, .c-columns .c-release-tracklist { max-width: none; margin: 0; padding: 0; }
.c-columns .c-release-links + .c-release-tracklist { margin-top: 32px; }
.c-release-links__players { margin-top: 16px; }
.c-release-links__players-label { margin: 0 0 8px; font-size: 12px; text-transform: uppercase; letter-spacing: 0.025em; }
.c-release-links__player-button { min-height: 32px; padding: 6px 12px; border-radius: 999px; font-size: 12px; }
.c-release-links__player-button:hover { color: var(--bc-color-primary); }
.c-release-links__player-button[aria-pressed="true"]:hover { color: var(--bc-color-on-primary); }
.c-release-links__player-icon { width: 20px; height: 20px; }
.c-release-links__player:not(:empty) { margin-top: 12px; }
.c-release-links__player iframe { border-radius: 8px; }
.c-release-tracklist { margin-top: 32px; }
.c-release-tracklist h2 { margin: 0 0 12px; font-size: 20px; }
.c-release-tracklist--numbered .c-release-tracklist__tracks { border-block: 1px solid color-mix(in srgb, var(--bc-color-text) 10%, transparent); }
.c-release-tracklist--numbered .c-release-tracklist__track { gap: 16px; padding: 8px 0; }
.c-release-tracklist--numbered .c-release-tracklist__track + .c-release-tracklist__track { border-top: 1px solid color-mix(in srgb, var(--bc-color-text) 10%, transparent); }
.c-release-tracklist__number { font-size: 14px; }
.c-release-tracklist__title a { color: var(--bc-color-text); text-decoration-color: color-mix(in srgb, var(--bc-color-text) 40%, transparent); text-underline-offset: 3px; }
.c-release-tracklist__title a:hover { color: var(--bc-color-primary); text-decoration-color: currentColor; }
.c-release-story, .c-release-credits { margin-top: 48px; padding-top: 48px; border-top: 1px solid color-mix(in srgb, var(--bc-color-text) 15%, transparent); }
.c-release-story h2, .c-release-credits h2 {
  display: inline-block;
  margin: 0 0 24px;
  padding-bottom: 4px;
  border-bottom: 4px solid color-mix(in srgb, var(--bc-color-muted-text) 60%, transparent);
  font-size: 24px;
}
.c-release-credits__text { margin: 0; line-height: 1.75; }

/* Songs & Lyrics (#90): letters in one to three columns; songs with lyrics open them in a box over the page */
.c-song-list { max-width: var(--bc-content-width); margin: 0 auto; padding: 48px 24px; }
.c-song-list__intro { margin: 0 0 24px; }
.c-song-list__letters { columns: 1; column-gap: 40px; }
@media (min-width: 40em) { .c-song-list__letters { columns: 2; } }
@media (min-width: 64em) { .c-song-list__letters { columns: 3; } }
.c-song-list__group { margin-bottom: 24px; }
.c-song-list__letter { margin: 0 0 8px; font-size: 20px; }
.c-song-list__item { padding: 2px 0; }
.c-song-list__lyrics-link { color: var(--bc-color-text); text-decoration-color: color-mix(in srgb, var(--bc-color-text) 40%, transparent); text-underline-offset: 3px; transition: color 0.15s; }
.c-song-list__lyrics-link:hover { color: var(--bc-color-primary); text-decoration-color: currentColor; }
.c-song-list__mark { font-size: 12px; }
.c-song-list__dialog { width: min(42rem, 100% - 32px); max-height: calc(100% - 32px); border-radius: 8px; }
.c-song-list__dialog::backdrop { background: rgb(0 0 0 / 0.8); }
@media (min-width: 40em) { .c-song-list__dialog { width: min(42rem, 100% - 64px); max-height: calc(100% - 64px); } }
@media (min-width: 48em) { .c-song-list__dialog { width: min(42rem, 100% - 96px); max-height: calc(100% - 96px); } }
.c-song-list__dialog-head { padding: 16px 24px; }
.c-song-list__dialog-title { font-size: 24px; letter-spacing: 0.025em; }
.c-song-list__dialog-writers { margin-top: 4px; font-size: 14px; }
.c-song-list__dialog-lyrics { padding: 24px; line-height: 1.625; }
.c-song-list__dialog-foot { padding: 12px 24px; font-size: 14px; }
.c-song-list__dialog-foot a { text-decoration: none; }
.c-song-list__dialog-foot a:hover { text-decoration: underline; }

/* A Song: who wrote it above a rule, the title, its notes; the lyrics as a Section */
.c-song-header, .c-song-notes, .c-song-lyrics { max-width: var(--bc-content-width); margin: 0 auto; padding-inline: 24px; }
.c-song-header { padding-top: 32px; }
/* The rule stays when a Song has no writers: it sits above the title. */
.c-song-header--writers-first h1 { padding-top: 24px; border-top: 2px solid color-mix(in srgb, var(--bc-color-text) 40%, transparent); }
.c-song-header--writers-first .c-song-header__writers + h1 { margin-top: 16px; }
.c-song-header--writers-first .c-song-header__writers {
  margin: 0;
  color: var(--bc-color-muted-text);
  font-size: 12px;
  text-transform: uppercase;
  letter-spacing: 0.025em;
}
.c-song-header h1 { margin: 24px 0; font-size: 30px; letter-spacing: 0.025em; }
@media (min-width: 48em) { .c-song-header h1 { font-size: 36px; } }
.c-song-notes > * { max-width: 65ch; font-size: 18px; }
.c-song-lyrics { margin-top: 48px; padding-top: 48px; border-top: 1px solid color-mix(in srgb, var(--bc-color-text) 15%, transparent); }
.c-song-lyrics h2 {
  display: inline-block;
  margin: 0 0 24px;
  padding-bottom: 4px;
  border-bottom: 4px solid color-mix(in srgb, var(--bc-color-muted-text) 60%, transparent);
  font-size: 24px;
}
.c-song-lyrics__verse { max-width: 65ch; }

/* Photos and Videos (#91): framed cards, two then three across, the whole card opening the gallery */
.c-photo-gallery-list, .c-video-gallery-list { max-width: var(--bc-content-width); margin: 0 auto; padding: 48px 24px; }
.c-breadcrumbs + :is(.c-photo-gallery-list, .c-video-gallery-list) { padding-top: 32px; }
.c-photo-gallery-list__items, .c-video-gallery-list__items { gap: 24px; grid-template-columns: 1fr; }
@media (min-width: 40em) { .c-photo-gallery-list__items, .c-video-gallery-list__items { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (min-width: 64em) { .c-photo-gallery-list__items, .c-video-gallery-list__items { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
:is(.c-photo-gallery-list--cards, .c-video-gallery-list--cards) :is(.c-photo-gallery-list__item, .c-video-gallery-list__item) { padding: 12px; border-radius: 8px; overflow: hidden; transition: background-color 0.15s; }
:is(.c-photo-gallery-list--cards, .c-video-gallery-list--cards) :is(.c-photo-gallery-list__item, .c-video-gallery-list__item):hover { background: color-mix(in srgb, var(--bc-color-surface) 80%, transparent); }
.c-photo-gallery-list__cover, .c-video-gallery-list__cover { display: block; margin: 0; aspect-ratio: 4 / 3; border-radius: 6px; }
.c-video-gallery-list__cover { aspect-ratio: 16 / 9; }
@media (prefers-reduced-motion: no-preference) {
  .c-photo-gallery-list__cover, .c-video-gallery-list__cover { transition: transform 0.3s ease; }
  :is(.c-photo-gallery-list__item, .c-video-gallery-list__item):hover :is(.c-photo-gallery-list__cover, .c-video-gallery-list__cover) { transform: scale(1.05); }
}
.c-photo-gallery-list__previews, .c-video-gallery-list__previews { position: relative; gap: 6px; margin: 8px 0 0; }
.c-photo-gallery-list__preview, .c-photo-gallery-list__more, .c-video-gallery-list__preview, .c-video-gallery-list__more { border-radius: 2px; }
.c-photo-gallery-list__more, .c-video-gallery-list__more { background: color-mix(in srgb, var(--bc-color-text) 10%, transparent); font-size: 12px; }
.c-photo-gallery-list__title, .c-video-gallery-list__title { margin: 8px 0 0; font-size: 16px; letter-spacing: 0.025em; }
.c-photo-gallery-list__title a, .c-video-gallery-list__title a { color: var(--bc-color-heading); text-decoration: none; transition: color 0.15s; }
:is(.c-photo-gallery-list__item, .c-video-gallery-list__item):hover :is(.c-photo-gallery-list__title, .c-video-gallery-list__title) a { color: var(--bc-color-primary); }
.c-photo-gallery-list__meta, .c-video-gallery-list__meta { margin: 2px 0 0; font-size: 14px; }

/* A gallery: how many above the title, the description, then the photos in rows or the videos as posters */
.c-photo-gallery-header, .c-video-gallery-header { margin: 0 auto; padding: 48px 24px 0; }
.c-breadcrumbs + :is(.c-photo-gallery-header, .c-video-gallery-header) { padding-top: 32px; }
:is(.c-photo-gallery-header, .c-video-gallery-header) :is(.c-photo-gallery-header__meta, .c-video-gallery-header__meta) { margin: 0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.025em; }
.c-photo-gallery-header h1, .c-video-gallery-header h1 { margin: 4px 0 0; font-size: 24px; letter-spacing: 0.025em; }
@media (min-width: 48em) { .c-photo-gallery-header h1, .c-video-gallery-header h1 { font-size: 30px; } }
.c-photo-gallery-header__description, .c-video-gallery-header__description { max-width: 65ch; margin: 12px 0 0; color: var(--bc-color-muted-text); }
.c-photo-gallery, .c-video-gallery { margin: 0 auto; padding: 32px 24px 48px; }
.c-photo-gallery--rows .c-photo-gallery__items { --c-photo-gallery-row-height: 150px; gap: 8px; }
@media (min-width: 40em) { .c-photo-gallery--rows .c-photo-gallery__items { --c-photo-gallery-row-height: 200px; } }
@media (min-width: 64em) { .c-photo-gallery--rows .c-photo-gallery__items { --c-photo-gallery-row-height: 250px; } }
.c-photo-gallery--rows .c-photo-gallery__item { border-radius: 6px; }
@media (prefers-reduced-motion: no-preference) {
  .c-photo-gallery--rows .c-photo-gallery__item img { transition: transform 0.3s ease; }
  .c-photo-gallery--rows .c-photo-gallery__item:is(:hover, :focus-within) img { transform: scale(1.03); }
}
.c-photo-gallery--captions-over figcaption { padding: 32px 8px 8px; background: linear-gradient(transparent, rgb(0 0 0 / 0.85) 24px); color: #fff; font-size: 14px; line-height: 1.3; display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
@media (hover: hover) and (prefers-reduced-motion: no-preference) {
  .c-photo-gallery--captions-over .c-photo-gallery__item figcaption { transition: opacity 0.2s, translate 0.2s; }
  .c-photo-gallery--captions-over .c-photo-gallery__item:has(.c-photo-gallery__open):not(:hover, :focus-within) figcaption { translate: 0 100%; }
}
.c-photo-gallery--captions-over .c-photo-gallery__credit { color: rgb(255 255 255 / 0.7); font-size: 12px; display: inline; margin-left: 6px; }
.c-photo-gallery__lightbox { background: rgb(0 0 0 / 0.95); color: #fff; }
.c-photo-gallery__lightbox figcaption { margin-top: 8px; font-size: 14px; }
.c-photo-gallery__lightbox .c-photo-gallery__credit { color: rgb(255 255 255 / 0.5); font-size: 12px; }
.c-photo-gallery__lightbox-title { margin: 0; font-size: 14px; }
@media (max-width: 39.99em) { .c-photo-gallery__lightbox-title { display: none; } }
.c-photo-gallery__lightbox-nav button { min-width: 48px; min-height: 48px; border-radius: 999px; border-color: rgb(255 255 255 / 0.5); }
.c-photo-gallery__lightbox-thumbnail { border-radius: 4px; opacity: 0.4; }
.c-photo-gallery__lightbox-thumbnail[aria-current="true"] { opacity: 1; }
.c-video-gallery--posters .c-video-gallery__items { gap: 24px; grid-template-columns: 1fr; }
@media (min-width: 40em) { .c-video-gallery--posters .c-video-gallery__items { grid-template-columns: repeat(2, minmax(0, 1fr)); } }
@media (min-width: 64em) { .c-video-gallery--posters .c-video-gallery__items { grid-template-columns: repeat(3, minmax(0, 1fr)); } }
.c-video-gallery__poster { border-radius: 6px; }
.c-video-gallery__title { margin: 12px 0 0; font-size: 18px; letter-spacing: 0.025em; }
.c-video-gallery__date { margin: 4px 0 0; font-size: 12px; text-transform: uppercase; letter-spacing: 0.025em; }
.c-video-gallery__description { margin: 8px 0 0; color: var(--bc-color-muted-text); font-size: 14px; }
.c-video-gallery__dialog::backdrop { background: rgb(0 0 0 / 0.8); }
.c-photo-gallery__empty, .c-video-gallery__empty { max-width: var(--bc-content-width); margin: 0 auto; padding: 32px 24px 48px; }

/* On this day */
.c-gig-on-this-day__items { gap: 8px; }
.c-gig-on-this-day--years .c-gig-on-this-day__item { column-gap: 12px; }

/* Club sign-up box */
.c-call-to-action--box .c-call-to-action__inner { border-color: color-mix(in srgb, var(--bc-color-primary) 70%, transparent); border-radius: 8px; padding: 24px; }
.c-call-to-action__heading { font-size: 24px; }
@media (min-width: 48em) {
  .c-call-to-action--box .c-call-to-action__inner { padding: 32px; }
  .c-call-to-action__heading { font-size: 30px; }
}
.c-call-to-action__action { margin-top: 20px; }
.c-call-to-action__button { padding: 10px 24px; font-size: 14px; letter-spacing: 0.05em; }
.c-call-to-action__button:hover { background: var(--bc-color-primary); color: var(--bc-color-on-primary); }

/* Logo wash: the white logo tinted a quarter of the way to the section's colour, clearing on hover; none on the home Page. */
.c-header__brand { position: relative; }
.c-header__brand::after {
  content: "";
  position: absolute;
  inset: 0;
  background: var(--bc-color-primary);
  mix-blend-mode: multiply;
  opacity: 0.25;
  pointer-events: none;
  transition: opacity 0.2s;
}
.c-header__brand:hover::after,
.c-header__brand:focus-visible::after { opacity: 0; }
[data-page="/"] .c-header__brand::after { content: none; }
`;
