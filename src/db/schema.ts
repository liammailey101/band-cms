import { sql } from "drizzle-orm";
import { CONTENT_TYPE_NAMES } from "../content/content-type-names";
import {
  type AnyPgColumn,
  bigint,
  boolean,
  check,
  date,
  index,
  integer,
  smallint,
  jsonb,
  pgEnum,
  pgTable,
  primaryKey,
  text,
  timestamp,
  uniqueIndex,
  uuid,
} from "drizzle-orm/pg-core";

const id = () => uuid("id").primaryKey().defaultRandom();
const createdAt = () =>
  timestamp("created_at", { withTimezone: true }).notNull().defaultNow();

/** Why a Workspace is Suspended (#273): payment not made, or a Platform owner's decision. */
export const suspensionCause = pgEnum("suspension_cause", ["payment", "by-hand"]);

/** One management company's account (CONTEXT.md: Workspace). */
export const workspaces = pgTable("workspaces", {
  id: id(),
  name: text("name").notNull(),
  /** Label of the Workspace's admin sign-in address: `admin.<PLATFORM_DOMAIN>/<slug>`. */
  slug: text("slug").notNull().unique(),
  /** Creator purchases we give the Workspace to use on Sites of its choosing, as for the pilot (#219): how many are left. */
  freeCreatorsLeft: integer("free_creators_left").notNull().default(0),
  /** For a Workspace we invited (#270): payment details are due by then, unless all its Sites are free. Null for Workspaces made before. */
  paymentDueBy: timestamp("payment_due_by", { withTimezone: true }),
  /** When it became a Suspended Workspace (CONTEXT.md); null while it isn't. */
  suspendedAt: timestamp("suspended_at", { withTimezone: true }),
  /** Why it is Suspended (#273): "payment" lifts by itself once it pays; "by-hand" only a Platform owner lifts. Set with `suspendedAt`. */
  suspendedFor: suspensionCause("suspended_for"),
  /** When it became a Closed Workspace (CONTEXT.md); null while it isn't. Everything in it is deleted 90 days later. */
  closedAt: timestamp("closed_at", { withTimezone: true }),
  /** Warnings sent that a Workspace Suspended for non-payment is about to be closed (#274): 1 at 5 months, 2 a week before. Back to 0 when lifted. */
  closingWarnings: integer("closing_warnings").notNull().default(0),
  /** When a Platform owner paused the AI site creator for this Workspace (#277); null while it runs. */
  aiPausedAt: timestamp("ai_paused_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [check("workspaces_suspended_with_cause", sql`(${t.suspendedAt} is null) = (${t.suspendedFor} is null)`)]);

/**
 * A person who works in one Workspace (CONTEXT.md: Staff). The same email can
 * hold separate Staff accounts in different Workspaces (ADR 0004).
 */
export const staff = pgTable(
  "staff",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    /** Always stored lower-case (enforced), so the per-Workspace uniqueness ignores case. */
    email: text("email").notNull(),
    name: text("name").notNull(),
    /** Workspace owners control Artists, Sites and invitations for the whole Workspace. */
    isOwner: boolean("is_owner").notNull().default(false),
    /** When Band CMS invited this owner from the Platform admin (#270); null for everyone else. */
    platformInvitedAt: timestamp("platform_invited_at", { withTimezone: true }),
    /** Rows per page this Staff member chose on each admin list, by list name. A list not here uses its default. */
    listPageSizes: jsonb("list_page_sizes").$type<Record<string, number>>().notNull().default({}),
    /** How each admin list that can be seen two ways is shown to this Staff member, by list name: "grid" or "list". */
    listViews: jsonb("list_views").$type<Record<string, "grid" | "list">>().notNull().default({}),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("staff_workspace_email_unique").on(t.workspaceId, t.email),
    check("staff_email_lower_case", sql`${t.email} = lower(${t.email})`),
  ],
);

/** An emailed sign-in link. Only a hash of its token is kept. */
export const signInLinks = pgTable("sign_in_links", {
  id: id(),
  staffId: uuid("staff_id")
    .notNull()
    .references(() => staff.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  /** Set when the link is used; a used link never works again. */
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("sign_in_links_staff").on(t.staffId)]);

/** A signed-in admin session. Only a hash of its token is kept. */
export const staffSessions = pgTable("staff_sessions", {
  id: id(),
  staffId: uuid("staff_id")
    .notNull()
    .references(() => staff.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [index("staff_sessions_staff").on(t.staffId)]);

/** A solo act or band managed within a Workspace (CONTEXT.md: Artist). */
export const artists = pgTable("artists", {
  id: id(),
  workspaceId: uuid("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  /** Whether Artist contributors (CONTEXT.md) may be given logins for this Artist. Off unless an owner turns it on. */
  contributorsEnabled: boolean("contributors_enabled").notNull().default(false),
  /** Whether a contributor's Drafts need a Staff Approval to go live (the default), or they publish directly. */
  contributorApproval: boolean("contributor_approval").notNull().default(true),
  /** The member number given to this Artist's newest Fan; the next Fan gets one more. */
  lastMemberNumber: integer("last_member_number").notNull().default(0),
  /**
   * The Site the Artist chose as its Main Site (CONTEXT.md: Main Site). Null
   * until one is chosen, or once the chosen Site is deleted: the Artist's
   * oldest Site is its Main Site then (src/sites/main-site.ts).
   */
  mainSiteId: uuid("main_site_id").references((): AnyPgColumn => sites.id, { onDelete: "set null" }),
  createdAt: createdAt(),
}, (t) => [index("artists_workspace").on(t.workspaceId)]);

/** One website with its own address, belonging to an Artist (CONTEXT.md: Site). */
/** What a Site is billed at (CONTEXT.md: Plan). */
export const sitePlan = pgEnum("site_plan", ["standard", "plus", "pro"]);

export const sites = pgTable("sites", {
  id: id(),
  artistId: uuid("artist_id")
    .notNull()
    .references(() => artists.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  /** Label of the free platform address: `<subdomain>.<PLATFORM_DOMAIN>`. */
  subdomain: text("subdomain").notNull().unique(),
  /** The Theme version visitors see (`theme_versions.number`); null shows the default Theme. */
  publishedThemeVersion: integer("published_theme_version"),
  /** Not billed until this time (such as the pilot's free first year); null when billed as usual. Set by us, not by the Workspace. */
  freeUntil: timestamp("free_until", { withTimezone: true }),
  /** The Plan the Site is billed at (CONTEXT.md: Plan); src/billing/plan.ts says whether it has Plus. */
  plan: sitePlan("plan").notNull().default("standard"),
  /** The Site's redirects, one a line as "old address | where it goes" (src/sites/redirects.ts); checked when saved. */
  redirects: text("redirects").notNull().default(""),
  /**
   * The last accessibility check of a design made with Design with AI
   * (#213, src/ai/design-checks.ts); null for a Site never designed with it.
   * Publishing its Pages and Theme is refused until it passes.
   */
  designCheck: jsonb("design_check").$type<DesignCheck>(),
  createdAt: createdAt(),
}, (t) => [index("sites_artist").on(t.artistId)]);

/** One WCAG 2.2 AA rule that failed on one Page at one width (src/ai/page-checks.ts). */
export type A11yFailure = {
  path: string;
  view: "desktop" | "phone";
  /** axe's rule id, such as color-contrast. */
  rule: string;
  impact: string | null;
  /** axe's one-line summary of the rule. */
  help: string;
  /** How many places on the Page fail it. */
  count: number;
  /** The first place, by its class name where it has one. */
  example: string;
  /** What axe found at the first place, such as the contrast it measured. */
  detail: string;
};

/** A Site's last design check: passed, failed with what is left to fix, or not run (no browser, or the Pages didn't load). */
export type DesignCheck = {
  state: "passed" | "failed" | "unchecked";
  /** When the check started. */
  checkedAt: string;
  /** A fingerprint of the custom CSS checked: once the CSS differs, the design needs checking again before it is published. */
  css?: string;
  failures: A11yFailure[];
};

/** What a Staff member may do for one Artist (CONTEXT.md: Designer, Editor). */
export const artistRole = pgEnum("artist_role", ["designer", "editor", "contributor"]);
export type ArtistRole = (typeof artistRole.enumValues)[number];

/** A Staff member's role on one Artist. Workspace owners need none: they can do everything. */
export const artistRoles = pgTable(
  "artist_roles",
  {
    staffId: uuid("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    role: artistRole("role").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.staffId, t.artistId] }), index("artist_roles_artist").on(t.artistId)],
);

/**
 * The Content types a Site can give a Detail layout (CONTEXT.md: Detail
 * layout). Each later Content type (releases, gigs...) joins this list.
 */
export const contentType = pgEnum("content_type", CONTENT_TYPE_NAMES);
export type ContentType = (typeof contentType.enumValues)[number];

/** A Page before its last Try another layout (pages.layout_before): the Page wireframe it was from, if known, and its Components then. */
export type LayoutBefore = { wireframe: string | null; components: PageDraft["components"] };

/** A Page as a Designer is editing it; the shape of `pages.draft`. */
export type PageDraft = {
  path: string;
  title: string;
  seoTitle: string | null;
  seoDescription: string | null;
  /** Ask search engines not to list the Page (a robots noindex). Missing in Drafts saved before it existed. */
  hideFromSearch?: boolean;
  /** Show the Page without the Site frame, such as a Link-in-bio page. Missing in Drafts saved before it existed. */
  hideFrame?: boolean;
  /**
   * Every Component on the Page, in order. One inside a layout Component
   * (CONTEXT.md: Layout Component) names it as `parent`, and which of its
   * slots (a column; 0 for a section) it sits in; the rest sit on the Page.
   */
  components: { id: string; type: string; props: Record<string, unknown>; parent?: string; slot?: number }[];
};

/** A single addressable page of a Site (CONTEXT.md: Page). */
export const pages = pgTable(
  "pages",
  {
    id: id(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    /**
     * URL path on the Site, always starting with "/" (the home Page is "/").
     * For a Detail layout, the URL pattern its items are shown at, such as
     * "/news/{slug}" (src/content/url-pattern.ts).
     */
    path: text("path").notNull(),
    /** Set when this Page is the Site's Detail layout for that Content type; never served at `path` itself. */
    detailOf: contentType("detail_of"),
    /**
     * For a News post Detail layout only: the tag of the posts it shows (a
     * section of the Site, such as live reviews), always lower case. Null for
     * the type's main Detail layout, which shows the posts no tagged layout takes.
     */
    detailTag: text("detail_tag"),
    title: text("title").notNull(),
    /** Search-engine title and description of the live Page; the title falls back to `title`. */
    seoTitle: text("seo_title"),
    seoDescription: text("seo_description"),
    /** The live Page asks search engines not to list it (a robots noindex), such as a press kit or search results. */
    hideFromSearch: boolean("hide_from_search").notNull().default(false),
    /**
     * The live Page shows without the Site frame (no header, footer or announcement bar), such as a
     * Link-in-bio page; the skip link, cookie banner and links to the Legal pages still show.
     */
    hideFrame: boolean("hide_frame").notNull().default(false),
    /**
     * A booked Home takeover (CONTEXT.md: Home takeover): from this time until `takeoverEndsAt` the live
     * Page shows at the Site's home address instead of the home Page, while the Site is on Plus. Both
     * set or neither; booked straight away, not through the Draft. Bookings on one Site never overlap.
     */
    takeoverStartsAt: timestamp("takeover_starts_at", { withTimezone: true }),
    takeoverEndsAt: timestamp("takeover_ends_at", { withTimezone: true }),
    /** Null while the Page is unpublished. */
    publishedAt: timestamp("published_at", { withTimezone: true }),
    /**
     * Unpublished changes (CONTEXT.md: Draft): the whole Page as it will be
     * once published, or null when there are none. Visitors never see it.
     */
    draft: jsonb("draft").$type<PageDraft>(),
    /**
     * The Site frame (CONTEXT.md: Site frame): the one Page per Site whose
     * Components (header, announcement bar, footer...) show around every
     * other Page. Never served at `path` itself.
     */
    isFrame: boolean("is_frame").notNull().default(false),
    /**
     * The Page wireframe (CONTEXT.md) the Page was built from or last switched
     * to with Try another layout (src/wireframes/page-layouts.ts); null for a
     * Page made by hand or before wireframes were recorded.
     */
    wireframe: text("wireframe"),
    /** The Page's layout before its last Try another layout, for Undo; null when there is nothing to undo. */
    layoutBefore: jsonb("layout_before").$type<LayoutBefore>(),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("pages_site_path_unique").on(t.siteId, t.path),
    uniqueIndex("pages_site_frame_unique").on(t.siteId).where(sql`${t.isFrame}`),
    // A Home takeover booking has both times, ending after it starts, or neither.
    check(
      "pages_takeover_times",
      sql`(${t.takeoverStartsAt} is null and ${t.takeoverEndsAt} is null) or (${t.takeoverStartsAt} is not null and ${t.takeoverEndsAt} > ${t.takeoverStartsAt})`,
    ),
    // One Detail layout per Content type (and tag) per Site.
    uniqueIndex("pages_site_detail_unique")
      .on(t.siteId, t.detailOf, sql`coalesce(${t.detailTag}, '')`)
      .where(sql`${t.detailOf} is not null`),
  ],
);

/** A Component placed on a Page, in order (CONTEXT.md: Component). */
export const componentInstances = pgTable("component_instances", {
  id: id(),
  pageId: uuid("page_id")
    .notNull()
    .references(() => pages.id, { onDelete: "cascade" }),
  position: integer("position").notNull(),
  /** Which Component this is, e.g. "rich-text". */
  type: text("type").notNull(),
  /** The Component's settings and content; shape depends on `type`. */
  props: jsonb("props").notNull(),
  /** Inside a layout Component: that Component's `position` on the Page; null on the Page itself. */
  parentPosition: integer("parent_position"),
  /** Which of the parent's slots (a column; 0 for a section) it sits in. */
  slot: integer("slot").notNull().default(0),
  createdAt: createdAt(),
}, (t) => [index("component_instances_page_position").on(t.pageId, t.position)]);

/**
 * A private link that shows a Page's Draft on its Site, for Staff and anyone
 * they send it to. Only a hash of its token is kept; it stops working when it
 * expires or the Page is deleted.
 */
export const previewLinks = pgTable("preview_links", {
  id: id(),
  pageId: uuid("page_id")
    .notNull()
    .references(() => pages.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  /**
   * For a Detail layout's link: the Content item (of the layout's kind) whose Draft it shows, from that
   * item's Preview (#255); null to show the layout's usual sample. Not a foreign key, as the kind varies.
   */
  itemId: uuid("item_id"),
  createdBy: uuid("created_by").references(() => staff.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [index("preview_links_page").on(t.pageId)]);

/**
 * One saved state of a Site's Theme design tokens (CONTEXT.md: Theme). Every
 * save adds a version, numbered from 1 per Site, so any earlier look can be
 * restored. Versions above the Site's published one are its unpublished
 * Theme changes, shown only in previews.
 */
export const themeVersions = pgTable(
  "theme_versions",
  {
    id: id(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    /** The design tokens; shape checked by src/themes/tokens.ts. */
    tokens: jsonb("tokens").notNull(),
    /** Custom CSS, already checked by src/themes/custom-css.ts; served in the top cascade layer. */
    customCss: text("custom_css").notNull().default(""),
    createdBy: uuid("created_by").references(() => staff.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("theme_versions_site_number_unique").on(t.siteId, t.number)],
);

/**
 * A Theme a Workspace keeps for reuse (CONTEXT.md "Saved theme"): a copy of
 * one Site's tokens and custom CSS. Applying it copies it into a Site's own
 * Theme versions, so changing or deleting it never alters a Site.
 */
export const savedThemes = pgTable(
  "saved_themes",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** The design tokens; shape checked by src/themes/tokens.ts when applied. */
    tokens: jsonb("tokens").notNull(),
    customCss: text("custom_css").notNull().default(""),
    /** The Site it was last saved from, for its list; kept if that Site goes. */
    savedFromSiteId: uuid("saved_from_site_id").references(() => sites.id, { onDelete: "set null" }),
    savedBy: uuid("saved_by").references(() => staff.id, { onDelete: "set null" }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("saved_themes_workspace_name_unique").on(t.workspaceId, sql`lower(${t.name})`)],
);

/**
 * A Staff member's last custom CSS that failed its check, kept so the
 * editor can show it again with the problem instead of losing their work.
 * Never served; cleared when they next save successfully.
 */
export const customCssAttempts = pgTable(
  "custom_css_attempts",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    staffId: uuid("staff_id")
      .notNull()
      .references(() => staff.id, { onDelete: "cascade" }),
    css: text("css").notNull(),
    createdAt: createdAt(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.staffId] }), index("custom_css_attempts_staff").on(t.staffId)],
);

/** What kind of thing a media item is; decides how it is checked, stored and shown. */
export const mediaKind = pgEnum("media_kind", ["image", "video", "audio", "file"]);
export type MediaKind = (typeof mediaKind.enumValues)[number];

/**
 * An image, video, audio clip or file in an Artist's media library (CONTEXT.md:
 * Media). Usable on any of that Artist's Sites and nowhere else. The bytes
 * live in media storage (src/media/storage.ts) under `<artistId>/<id>/`.
 */
export const media = pgTable(
  "media",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    kind: mediaKind("kind").notNull(),
    /** What Staff call it and search by; starts as the uploaded file's name. */
    title: text("title").notNull(),
    /** The uploaded file's name, for downloads. */
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    /** Size of the original, in bytes. */
    size: integer("size").notNull(),
    /** Images only: the original's size in pixels (after EXIF rotation). */
    width: integer("width"),
    height: integer("height"),
    /** Images only: what the image shows, read out to screen reader users. Null while it has none. */
    altText: text("alt_text"),
    /** Images only: purely decorative, so it needs no alt text. */
    decorative: boolean("decorative").notNull().default(false),
    /** Images only: words shown under the image where a Component shows captions, such as press photos. */
    caption: text("caption").notNull().default(""),
    /** Images only: who to credit for it (the photographer), shown with it where a Component shows credits. */
    credit: text("credit").notNull().default(""),
    /** Resized widths stored as WebP (images only), smallest first. */
    variants: jsonb("variants").$type<number[]>().notNull().default([]),
    /** Audio only: true when a web-friendly MP3 copy (`web.mp3`) of a WAV or FLAC original is stored; Sites play that copy. */
    webCopy: boolean("web_copy").notNull().default(false),
    /** SHA-256 of the original, to warn about uploading the same file twice. Null for items stored before it was kept. */
    contentHash: text("content_hash"),
    /** Bumped when the file is replaced, so Sites' addresses change and no cached copy of the old file is shown. */
    fileVersion: integer("file_version").notNull().default(1),
    /** Images only: the important part, as percentages across and down, kept in view where a Site crops the image. Null: the middle. */
    focalX: smallint("focal_x"),
    focalY: smallint("focal_y"),
    uploadedBy: uuid("uploaded_by").references(() => staff.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("media_artist_created").on(t.artistId, t.createdAt), index("media_artist_hash").on(t.artistId, t.contentHash)],
);

/** A word an Artist's media is found by ("live", "1979 tour"): one Artist's own, stored lower case. */
export const mediaTags = pgTable(
  "media_tags",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("media_tags_artist_name_unique").on(t.artistId, t.name)],
);

/** Which tags each media item has. */
export const mediaItemTags = pgTable(
  "media_item_tags",
  {
    mediaId: uuid("media_id")
      .notNull()
      .references(() => media.id, { onDelete: "cascade" }),
    tagId: uuid("tag_id")
      .notNull()
      .references(() => mediaTags.id, { onDelete: "cascade" }),
  },
  (t) => [primaryKey({ columns: [t.mediaId, t.tagId] }), index("media_item_tags_tag").on(t.tagId)],
);

/**
 * Tags (and alt text) suggested for an untagged media item by the one-off tagging job, waiting for
 * someone to look them over and apply them. One per item; `appliedAt` is set once applied.
 */
export const mediaTagSuggestions = pgTable("media_tag_suggestions", {
  mediaId: uuid("media_id")
    .primaryKey()
    .references(() => media.id, { onDelete: "cascade" }),
  artistId: uuid("artist_id")
    .notNull()
    .references(() => artists.id, { onDelete: "cascade" }),
  /** Tags from where the item is used ("live", "1979", "news"), lower case. */
  usageTags: text("usage_tags").array().notNull().default(sql`'{}'::text[]`),
  /** Tags Claude suggested from looking at the photo; null until it has looked. */
  visionTags: text("vision_tags").array(),
  /** Alt text Claude suggested, for an image that has none; null when none was asked for or given. */
  altText: text("alt_text"),
  appliedAt: timestamp("applied_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("media_tag_suggestions_artist").on(t.artistId)]);

/** A News post as an Editor is changing it; the shape of `news_posts.draft`. */
export type NewsPostDraft = {
  slug: string;
  title: string;
  summary: string;
  /** Rich text blocks, as the Rich text Component stores them (src/components/rich-text.tsx). */
  body: unknown[];
  /** A media id from the Artist's library, or null. */
  coverImage: string | null;
  tags: string[];
  /** Who wrote it, such as "Jane Doe", shown as "By Jane Doe"; "" when not given. Drafts saved before authors existed have none. */
  author?: string;
};

/**
 * A News post (CONTEXT.md: Content). It belongs to the Artist, so every one
 * of the Artist's Sites that shows news shows it (ADR 0001). Like a Page it
 * is changed through a Draft; its live fields are what visitors see once
 * `published_at` has passed, so a post published with a future time is
 * scheduled with no job needed to release it.
 */
export const newsPosts = pgTable(
  "news_posts",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    /** Its name in URLs, unique per Artist, such as "new-album-announced". */
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    summary: text("summary").notNull().default(""),
    body: jsonb("body").$type<NewsPostDraft["body"]>().notNull().default([]),
    coverImage: uuid("cover_image").references(() => media.id, { onDelete: "set null" }),
    /** Lower case, so filters match however they were typed. */
    tags: text("tags").array().notNull().default(sql`'{}'::text[]`),
    /** Who wrote it; "" when not given. */
    author: text("author").notNull().default(""),
    /** When it goes or went live, shown as its date; null while never published. */
    publishedAt: timestamp("published_at", { withTimezone: true }),
    /** Unpublished changes (CONTEXT.md: Draft), or null when there are none. */
    draft: jsonb("draft").$type<NewsPostDraft>(),
    createdBy: uuid("created_by").references(() => staff.id, { onDelete: "set null" }),
    /** Written by the AI site creator in a Design session (#214): started as a Draft, marked in the admin. */
    madeByAi: boolean("made_by_ai").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("news_posts_artist_slug_unique").on(t.artistId, t.slug),
    index("news_posts_artist_published").on(t.artistId, t.publishedAt),
  ],
);

/** Where a Gig's tickets stand, shown beside it on Sites. */
export const gigStatus = pgEnum("gig_status", ["tickets-soon", "on-sale", "sold-out", "free", "postponed", "cancelled"]);
export type GigStatus = (typeof gigStatus.enumValues)[number];

/** The fields of a Gig that Bandsintown sync fills in. */
export type BandsintownGigFields = Pick<GigDraft, "date" | "time" | "venue" | "city" | "country" | "ticketUrl" | "status" | "supportActs">;

/** A Gig as an Editor is changing it; the shape of `gigs.draft`. */
export type GigDraft = {
  slug: string;
  /** "2026-12-10", the day in the UK. */
  date: string;
  /** "20:00", or null when not yet known. */
  time: string | null;
  venue: string;
  city: string;
  country: string;
  ticketUrl: string | null;
  status: GigStatus;
  supportActs: string[];
  /** Song titles in the order played. */
  setList: string[];
  /** A path on the Site or an https address of the Gig's photos, or null. */
  galleryUrl: string | null;
};

/**
 * A Gig (CONTEXT.md: Gig): one show by an Artist, past or to come. Content,
 * so every Site of the Artist shows it (ADR 0001). Changed through a Draft
 * like News posts; `published_at` is when it was first put live (null while
 * never published), not its date.
 */
export const gigs = pgTable(
  "gigs",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    time: text("time"),
    venue: text("venue").notNull(),
    city: text("city").notNull().default(""),
    country: text("country").notNull().default(""),
    ticketUrl: text("ticket_url"),
    status: gigStatus("status").notNull().default("on-sale"),
    supportActs: text("support_acts").array().notNull().default(sql`'{}'::text[]`),
    setList: text("set_list").array().notNull().default(sql`'{}'::text[]`),
    galleryUrl: text("gallery_url"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    draft: jsonb("draft").$type<GigDraft>(),
    /** The Bandsintown event this Gig is synced from (src/content/bandsintown.ts), or null for one added by hand. */
    bandsintownId: text("bandsintown_id"),
    /** The Gig's fields as Bandsintown last gave them: a Gig no longer matching them was edited by hand. */
    bandsintownFields: jsonb("bandsintown_fields").$type<BandsintownGigFields>(),
    /** Newer fields from Bandsintown not applied because the Gig was edited by hand, until Staff take or ignore them. */
    bandsintownPending: jsonb("bandsintown_pending").$type<BandsintownGigFields>(),
    createdBy: uuid("created_by").references(() => staff.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("gigs_artist_slug_unique").on(t.artistId, t.slug),
    uniqueIndex("gigs_artist_bandsintown_unique").on(t.artistId, t.bandsintownId),
    index("gigs_artist_date").on(t.artistId, t.date),
  ],
);

/** What kind of record a Release is; discographies group and filter by it. */
export const releaseType = pgEnum("release_type", ["album", "ep", "single", "live", "compilation", "other"]);
export type ReleaseType = (typeof releaseType.enumValues)[number];

/** The streaming services a Release can link to, in the order Sites list them. */
export const STREAMING_SERVICES = ["spotify", "apple-music", "youtube-music", "amazon-music", "tidal", "deezer", "bandcamp", "soundcloud"] as const;
export type StreamingService = (typeof STREAMING_SERVICES)[number];

/** Whether a track's audio is the whole track or a short clip of it. */
export const TRACK_AUDIO_PARTS = ["full", "clip"] as const;
export type TrackAudioPart = (typeof TRACK_AUDIO_PARTS)[number];

/** An audio file of the Artist's media library that plays a track (CONTEXT.md: Audio player). */
export type TrackAudio = { media: string; part: TrackAudioPart };

export type ReleaseTrack = {
  title: string;
  /** "3:45", or null when not given. */
  length: string | null;
  /** Plain text, lines kept; "" when none. */
  lyrics: string;
  /** The audio that plays it; absent or null when none (tracks saved before #184 have none). */
  audio?: TrackAudio | null;
};

/** A labelled https link, such as where to buy the vinyl. */
export type ReleaseLink = { label: string; url: string };

/** One person who played on or worked on a Release. */
export type ReleasePerson = { name: string; role: string };

/** A Release as an Editor is changing it; the shape of `releases.draft`. */
export type ReleaseDraft = {
  slug: string;
  title: string;
  type: ReleaseType;
  /** "1979-04-23", the day it came or comes out. */
  releaseDate: string;
  /** The record label, or "". */
  label: string;
  /** A media id of the Artist's library, or null. */
  artwork: string | null;
  /** In running order. */
  tracks: ReleaseTrack[];
  streamingLinks: Partial<Record<StreamingService, string>>;
  buyLinks: ReleaseLink[];
  /** One link that sends fans to their own streaming service, used before the per-service links where set. */
  smartLink: string | null;
  /** Where fans pre-save it before it comes out. */
  preSaveLink: string | null;
  /** Rich text blocks (src/components/rich-text.tsx): the story behind it. */
  story: unknown[];
  /** Plain text, such as "Produced by Roger Bechirian". */
  credits: string;
  personnel: ReleasePerson[];
};

/**
 * A Release (CONTEXT.md: Release): an album, EP, single or other record of
 * an Artist. Content, so every Site of the Artist shows it (ADR 0001).
 * Changed through a Draft like Gigs; `published_at` is when it was first put
 * live, not its release date.
 */
export const releases = pgTable(
  "releases",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    type: releaseType("type").notNull().default("album"),
    releaseDate: date("release_date", { mode: "string" }).notNull(),
    label: text("label").notNull().default(""),
    artwork: uuid("artwork").references(() => media.id, { onDelete: "set null" }),
    tracks: jsonb("tracks").$type<ReleaseTrack[]>().notNull().default([]),
    streamingLinks: jsonb("streaming_links").$type<Partial<Record<StreamingService, string>>>().notNull().default({}),
    buyLinks: jsonb("buy_links").$type<ReleaseLink[]>().notNull().default([]),
    smartLink: text("smart_link"),
    preSaveLink: text("pre_save_link"),
    story: jsonb("story").$type<unknown[]>().notNull().default([]),
    credits: text("credits").notNull().default(""),
    personnel: jsonb("personnel").$type<ReleasePerson[]>().notNull().default([]),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    draft: jsonb("draft").$type<ReleaseDraft>(),
    createdBy: uuid("created_by").references(() => staff.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("releases_artist_slug_unique").on(t.artistId, t.slug),
    index("releases_artist_date").on(t.artistId, t.releaseDate),
  ],
);

/** One photo of a Photo gallery: a media item of the Artist's library, with what to say under it. */
export type GalleryPhoto = {
  /** A media id of the Artist's library (an image). */
  media: string;
  /** "" when none. */
  caption: string;
  /** Who took it; "" when none. */
  credit: string;
};

/** A Photo gallery as an Editor is changing it; the shape of `photo_galleries.draft`. */
export type PhotoGalleryDraft = {
  slug: string;
  title: string;
  /** "1979-12-10": when the photos were taken, or the gallery's date. */
  date: string;
  /** "" when none; shown under the gallery's title on its page. Drafts saved before descriptions existed have none. */
  description?: string;
  /** A media id; null to use the first photo. */
  cover: string | null;
  /** In the order shown. */
  photos: GalleryPhoto[];
};

/**
 * A Photo gallery (CONTEXT.md: Photo gallery): photos of an Artist from the
 * media library, in order, with captions and credits. Content, so every Site
 * of the Artist shows it (ADR 0001). Changed through a Draft like Gigs.
 */
export const photoGalleries = pgTable(
  "photo_galleries",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    description: text("description").notNull().default(""),
    cover: uuid("cover").references(() => media.id, { onDelete: "set null" }),
    photos: jsonb("photos").$type<GalleryPhoto[]>().notNull().default([]),
    /** Its place in a hand-set order of the Artist's galleries (1 first); null when Editors have not placed it. */
    listPosition: integer("list_position"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    draft: jsonb("draft").$type<PhotoGalleryDraft>(),
    createdBy: uuid("created_by").references(() => staff.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("photo_galleries_artist_slug_unique").on(t.artistId, t.slug),
    index("photo_galleries_artist_date").on(t.artistId, t.date),
  ],
);

/** Where a gallery's video lives: embedded from YouTube or Vimeo, or uploaded to the Artist's media library. */
export const VIDEO_SOURCES = ["youtube", "vimeo", "upload"] as const;
export type VideoSource = (typeof VIDEO_SOURCES)[number];

/** One video of a Video gallery, in its place in the gallery's order. */
export type GalleryVideo = {
  source: VideoSource;
  /** YouTube: the 11-character video id. Vimeo: the video number, then "/" and the private hash of an unlisted video. Upload: a media id (a video). */
  ref: string;
  /** What the video is; "" to use the gallery's title and the video's place. Names the embedded player for screen readers. */
  title: string;
  /** "" when none. */
  description: string;
  /** "1979-12-10": when the video was made; "" or missing (videos saved before dates existed) when not given. */
  date?: string;
  /** Uploads only: a media id of a WebVTT captions file; null when none. */
  captions: string | null;
};

/** A Video gallery as an Editor is changing it; the shape of `video_galleries.draft`. */
export type VideoGalleryDraft = {
  slug: string;
  title: string;
  /** "1979-12-10": when the videos were made, or the gallery's date. */
  date: string;
  /** "" when none; lists show it under the title. */
  description: string;
  /** A media id (an image); null for none. */
  cover: string | null;
  /** In the order shown. */
  videos: GalleryVideo[];
};

/**
 * A Video gallery (CONTEXT.md: Video gallery): an Artist's videos from
 * YouTube, Vimeo or the media library, in order, with descriptions.
 * Content, so every Site of the Artist shows it (ADR 0001). Changed through
 * a Draft like Gigs.
 */
export const videoGalleries = pgTable(
  "video_galleries",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    date: date("date", { mode: "string" }).notNull(),
    description: text("description").notNull().default(""),
    cover: uuid("cover").references(() => media.id, { onDelete: "set null" }),
    videos: jsonb("videos").$type<GalleryVideo[]>().notNull().default([]),
    /** Its place in a hand-set order of the Artist's galleries (1 first); null when Editors have not placed it. */
    listPosition: integer("list_position"),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    draft: jsonb("draft").$type<VideoGalleryDraft>(),
    createdBy: uuid("created_by").references(() => staff.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("video_galleries_artist_slug_unique").on(t.artistId, t.slug),
    index("video_galleries_artist_date").on(t.artistId, t.date),
  ],
);

/** A Song as an Editor is changing it; the shape of `songs.draft`. */
export type SongDraft = {
  slug: string;
  title: string;
  /** Plain text, such as "John O'Neill"; "" when not given. */
  writers: string;
  /** Rich text blocks (src/components/rich-text.tsx): notes about the song. */
  notes: unknown[];
  /** Plain text, lines kept; "" when none. */
  lyrics: string;
};

/**
 * A Song (CONTEXT.md: Song): one song of an Artist, with its writers, notes
 * and lyrics, which any number of Releases can have on their tracklists
 * (tracks link to the Song of the same title). Content, so every Site of the
 * Artist shows it (ADR 0001). Changed through a Draft like Releases.
 */
export const songs = pgTable(
  "songs",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    slug: text("slug").notNull(),
    title: text("title").notNull(),
    writers: text("writers").notNull().default(""),
    notes: jsonb("notes").$type<unknown[]>().notNull().default([]),
    lyrics: text("lyrics").notNull().default(""),
    publishedAt: timestamp("published_at", { withTimezone: true }),
    draft: jsonb("draft").$type<SongDraft>(),
    createdBy: uuid("created_by").references(() => staff.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("songs_artist_slug_unique").on(t.artistId, t.slug),
    index("songs_artist_title").on(t.artistId, t.title),
  ],
);

/**
 * A URL name a live Content item used to have (CONTEXT.md: Old address): its
 * old addresses on every Site send visitors on to where it is now. One item
 * per old name and type; the latest to give it up has it.
 */
export const contentOldSlugs = pgTable(
  "content_old_slugs",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    contentType: contentType("content_type").notNull(),
    slug: text("slug").notNull(),
    /** The item that gave the name up. Not a foreign key (items live in one table per type); a deleted item's old names simply find nothing. */
    itemId: uuid("item_id").notNull(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("content_old_slugs_unique").on(t.artistId, t.contentType, t.slug)],
);

/** A link the Artist wants fans to follow or use, such as its Instagram or a Ko-fi page. */
export type ArtistLink = { label: string; url: string };

/** Who to contact to book the Artist, for its EPK; "" where not given. */
export type BookingContact = { name: string; email: string; phone: string };

/**
 * An Artist's profile (CONTEXT.md: Artist profile): bios, logo, hero images,
 * genre, links, and the press kit extras an EPK page shows. One per Artist,
 * shared by all its Sites (ADR 0001). Saved straight to its Sites, with no
 * Draft: it changes rarely and has no address of its own.
 */
export const artistProfiles = pgTable("artist_profiles", {
  artistId: uuid("artist_id")
    .primaryKey()
    .references(() => artists.id, { onDelete: "cascade" }),
  /** A sentence or two; "" when none. */
  shortBio: text("short_bio").notNull().default(""),
  /** Rich text blocks (src/components/rich-text.tsx). */
  longBio: jsonb("long_bio").$type<unknown[]>().notNull().default([]),
  genre: text("genre").notNull().default(""),
  /** A media id (an image); null for none. */
  logo: uuid("logo").references(() => media.id, { onDelete: "set null" }),
  /** Media ids of images, in order. */
  heroImages: jsonb("hero_images").$type<string[]>().notNull().default([]),
  socialLinks: jsonb("social_links").$type<ArtistLink[]>().notNull().default([]),
  /** Ways fans can support the Artist, such as Patreon or a merch store. */
  supporterLinks: jsonb("supporter_links").$type<ArtistLink[]>().notNull().default([]),
  /** Media ids of images for the press to download, in order. */
  pressPhotos: jsonb("press_photos").$type<string[]>().notNull().default([]),
  /** A media id (a file such as a PDF); null for none. */
  techRider: uuid("tech_rider").references(() => media.id, { onDelete: "set null" }),
  booking: jsonb("booking").$type<BookingContact>().notNull().default({ name: "", email: "", phone: "" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** A person in an Artist's line-up (CONTEXT.md: Line-up member). Content, not a login. */
export const lineupMembers = pgTable(
  "lineup_members",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    name: text("name").notNull(),
    /** Such as "Vocals" or "Bass, backing vocals"; "" when none. */
    role: text("role").notNull().default(""),
    /** A media id (an image); null for none. */
    photo: uuid("photo").references(() => media.id, { onDelete: "set null" }),
    /** Plain text, paragraphs separated by blank lines; "" when none. */
    bio: text("bio").notNull().default(""),
    /** Former members are kept, for "past members" lists. */
    current: boolean("current").notNull().default(true),
    /** Shown in this order, smallest first. */
    position: integer("position").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("lineup_members_artist_position").on(t.artistId, t.position)],
);

/** A quote from the press about an Artist (CONTEXT.md: Press quote), for its Sites and EPK. */
export const pressQuotes = pgTable(
  "press_quotes",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    outlet: text("outlet").notNull(),
    quote: text("quote").notNull(),
    /** The article, an https address; null for none. */
    link: text("link"),
    /** "2026-12-10" when published; null when not known. */
    date: date("date", { mode: "string" }),
    createdAt: createdAt(),
  },
  (t) => [index("press_quotes_artist_date").on(t.artistId, t.date)],
);

/** Where an Approval stands: waiting for Staff, or sent back to the contributor with a note. */
export const approvalStatus = pgEnum("approval_status", ["pending", "sent-back"]);
export type ApprovalStatus = (typeof approvalStatus.enumValues)[number];

/**
 * A contributor's Draft waiting for Staff Approval (CONTEXT.md: Approval), or
 * sent back with a note. One per Content item; gone once the item is
 * published or deleted.
 */
export const approvals = pgTable(
  "approvals",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    contentType: contentType("content_type").notNull(),
    itemId: uuid("item_id").notNull(),
    status: approvalStatus("status").notNull().default("pending"),
    submittedBy: uuid("submitted_by").references(() => staff.id, { onDelete: "set null" }),
    submittedAt: timestamp("submitted_at", { withTimezone: true }).notNull().defaultNow(),
    /** Why it was sent back; "" while pending. */
    note: text("note").notNull().default(""),
    decidedBy: uuid("decided_by").references(() => staff.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
  },
  (t) => [uniqueIndex("approvals_item_unique").on(t.contentType, t.itemId), index("approvals_artist_status").on(t.artistId, t.status)],
);

/**
 * A Fan (CONTEXT.md): a member of one Artist's Fan club, signed in by emailed
 * link on any of that Artist's Sites (ADR 0002). The same email on another
 * Artist is a separate Fan.
 */
export const fans = pgTable(
  "fans",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    /** Normalised (trimmed, lower case). */
    email: text("email").notNull(),
    /** Whether they agreed to the Artist's emails, and when (UK GDPR consent record). */
    newsletterOptIn: boolean("newsletter_opt_in").notNull().default(false),
    newsletterConsentAt: timestamp("newsletter_consent_at", { withTimezone: true }),
    lastSignedInAt: timestamp("last_signed_in_at", { withTimezone: true }),
    /** Their number in the Artist's Fan club, from 1, shown on the membership card. */
    memberNumber: integer("member_number").notNull(),
    /** The Fan whose invitation they joined from, if any. */
    invitedByFanId: uuid("invited_by_fan_id").references((): AnyPgColumn => fans.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("fans_artist_email").on(t.artistId, t.email), uniqueIndex("fans_artist_member_number").on(t.artistId, t.memberNumber)],
);

/**
 * An emailed Fan sign-in (or sign-up) link. Holds what the form asked for, so
 * a new Fan is only created once they confirm the link from their inbox.
 */
export const fanSignInLinks = pgTable("fan_sign_in_links", {
  id: id(),
  artistId: uuid("artist_id")
    .notNull()
    .references(() => artists.id, { onDelete: "cascade" }),
  siteId: uuid("site_id")
    .notNull()
    .references(() => sites.id, { onDelete: "cascade" }),
  email: text("email").notNull(),
  /** Whether the form's email opt-in was ticked. */
  optIn: boolean("opt_in").notNull().default(false),
  /** The Site path to go back to once signed in, such as "/fan-club". */
  returnPath: text("return_path").notNull().default("/"),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  usedAt: timestamp("used_at", { withTimezone: true }),
  createdAt: createdAt(),
}, (t) => [index("fan_sign_in_links_artist").on(t.artistId), index("fan_sign_in_links_site").on(t.siteId)]);

/** A signed-in Fan's session. Good on every Site of the Fan's Artist; its cookie belongs to one Site's address. */
export const fanSessions = pgTable("fan_sessions", {
  id: id(),
  fanId: uuid("fan_id")
    .notNull()
    .references(() => fans.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
}, (t) => [index("fan_sessions_fan").on(t.fanId)]);

/** A presale code for an Artist's Fans: shown only to signed-in Fans, on every Site of the Artist, as soon as saved. */
export const presaleCodes = pgTable(
  "presale_codes",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    /** What it is for, such as "Belfast Ulster Hall presale". */
    title: text("title").notNull(),
    code: text("code").notNull(),
    details: text("details").notNull().default(""),
    /** Where to use it, an https address; null for none. */
    link: text("link"),
    /** "2026-12-24": the last day Fans see it; null to show it until deleted. */
    showUntil: date("show_until", { mode: "string" }),
    createdAt: createdAt(),
  },
  (t) => [index("presale_codes_artist").on(t.artistId)],
);

/** A Fan's invitation to a friend, by email: counted to limit sending, and matched when the friend joins. */
export const fanInvites = pgTable(
  "fan_invites",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    fanId: uuid("fan_id")
      .notNull()
      .references(() => fans.id, { onDelete: "cascade" }),
    /** The friend's address, normalised. */
    email: text("email").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("fan_invites_artist_email").on(t.artistId, t.email), index("fan_invites_fan_created").on(t.fanId, t.createdAt)],
);

/** Where a Fan story stands: waiting for Staff, showing on Sites, or turned down. */
export const fanStoryStatus = pgEnum("fan_story_status", ["pending", "approved", "declined"]);
export type FanStoryStatus = (typeof fanStoryStatus.enumValues)[number];

/** A Fan's story, with photos, optionally about one of the Artist's Gigs (CONTEXT.md: Fan story). Shows on Sites only once Staff approve it. */
export const fanStories = pgTable(
  "fan_stories",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    /** The Fan who sent it. Deleting the Fan's account deletes their stories too (UK GDPR erasure). */
    fanId: uuid("fan_id")
      .notNull()
      .references(() => fans.id, { onDelete: "cascade" }),
    /** The Site it was sent from. */
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    /** The name the Fan wants shown with it. */
    authorName: text("author_name").notNull(),
    title: text("title").notNull(),
    body: text("body").notNull(),
    gigId: uuid("gig_id").references(() => gigs.id, { onDelete: "set null" }),
    status: fanStoryStatus("status").notNull().default("pending"),
    decidedBy: uuid("decided_by").references(() => staff.id, { onDelete: "set null" }),
    decidedAt: timestamp("decided_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("fan_stories_artist_status").on(t.artistId, t.status, t.decidedAt), index("fan_stories_fan_created").on(t.fanId, t.createdAt)],
);

/** A photo on a Fan story: resized WebP copies only (the upload itself isn't kept), with the Fan's description of it. */
export const fanStoryPhotos = pgTable(
  "fan_story_photos",
  {
    id: id(),
    storyId: uuid("story_id")
      .notNull()
      .references(() => fanStories.id, { onDelete: "cascade" }),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    position: integer("position").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    variants: jsonb("variants").$type<number[]>().notNull().default([]),
    /** What the photo shows, read out to screen reader users. */
    altText: text("alt_text").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("fan_story_photos_story").on(t.storyId, t.position), index("fan_story_photos_artist").on(t.artistId)],
);

/** What a Fan data request was (UK GDPR): the Artist's whole Fan list exported, one Fan's data exported, or one Fan deleted. */
export const fanDataRequestKind = pgEnum("fan_data_request_kind", ["list-export", "fan-export", "fan-deletion"]);
export type FanDataRequestKind = (typeof fanDataRequestKind.enumValues)[number];

/**
 * The record of each Fan data request Staff carried out, kept as evidence of
 * meeting UK GDPR duties. It names the Fan only by member number, so a
 * deletion's record holds none of their personal data.
 */
export const fanDataRequests = pgTable(
  "fan_data_requests",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    kind: fanDataRequestKind("kind").notNull(),
    /** The Fan's member number, for one Fan's export or deletion; null for the whole list. */
    memberNumber: integer("member_number"),
    /** How many Fans a list export held. */
    fanCount: integer("fan_count"),
    staffId: uuid("staff_id").references(() => staff.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("fan_data_requests_artist_created").on(t.artistId, t.createdAt)],
);

/**
 * Who runs a Site and how to reach them, for its generated privacy, cookie
 * and accessibility pages (src/sites/site-legal.ts). One row per Site, made
 * on first save; until then the pages name the Workspace and no contact.
 */
export const siteLegal = pgTable("site_legal", {
  siteId: uuid("site_id")
    .primaryKey()
    .references(() => sites.id, { onDelete: "cascade" }),
  /** Who is responsible for the Site and visitors' data (the data controller), such as the management company. */
  ownerName: text("owner_name").notNull().default(""),
  contactEmail: text("contact_email").notNull().default(""),
  postalAddress: text("postal_address").notNull().default(""),
  /** Services the platform can't see, one per line, such as "Mailchimp: sends the newsletter". */
  otherServices: text("other_services").notNull().default(""),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

export const mailingListProvider = pgEnum("mailing_list_provider", ["mailchimp", "kit"]);
export type MailingListProvider = (typeof mailingListProvider.enumValues)[number];

/**
 * An Artist's connected mailing list (src/mailing/mailing-lists.ts): the
 * Mailchimp audience or Kit form its sign-up Components send visitors to.
 * The API key is stored encrypted (src/security/secrets.ts). One per Artist.
 */
export const mailingLists = pgTable("mailing_lists", {
  artistId: uuid("artist_id")
    .primaryKey()
    .references(() => artists.id, { onDelete: "cascade" }),
  provider: mailingListProvider("provider").notNull(),
  apiKeyEncrypted: text("api_key_encrypted").notNull(),
  /** The Mailchimp audience id or Kit form id; null until Staff pick one. */
  listId: text("list_id"),
  listName: text("list_name"),
  connectedBy: uuid("connected_by").references(() => staff.id, { onDelete: "set null" }),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/** Recent mailing list sign-ups, by a hash of the address only, to cap how often one address is emailed (src/mailing/mailing-lists.ts). Kept a day. */
export const mailingSignUpAttempts = pgTable(
  "mailing_sign_up_attempts",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    emailHash: text("email_hash").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("mailing_sign_up_attempts_lookup").on(t.artistId, t.emailHash, t.createdAt)],
);

/** "not emailed": the form had no address, so the enquiry is kept in the admin only. */
export const enquiryEmailStatus = pgEnum("enquiry_email_status", ["sent", "failed", "not emailed"]);
export type EnquiryEmailStatus = (typeof enquiryEmailStatus.enumValues)[number];

/** One answer of an Enquiry, under the question it answers as the form asked it then. */
export type EnquiryAnswer = { label: string; value: string };

/**
 * A message a visitor sent with an enquiry form Component (CONTEXT.md:
 * Enquiry): kept for the Artist's owners and Editors, and emailed to the
 * address the form names. The questions are copied, so it reads the same
 * after the form changes. Kept until Staff delete it, or the Site goes.
 */
export const enquiries = pgTable(
  "enquiries",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    /** The form's name, as its settings gave it, such as "Booking enquiry". */
    formName: text("form_name").notNull(),
    /** Where it was emailed. */
    sentTo: text("sent_to").notNull(),
    /** The visitor's email address: replies go here. */
    replyTo: text("reply_to").notNull(),
    answers: jsonb("answers").$type<EnquiryAnswer[]>().notNull(),
    emailStatus: enquiryEmailStatus("email_status").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("enquiries_artist_created").on(t.artistId, t.createdAt), index("enquiries_site").on(t.siteId)],
);

/** Recent enquiries per Site, by a keyed hash of the sender's IP address only, to cap how many one sender can make (src/forms/enquiries.ts). Kept a day. */
export const enquiryAttempts = pgTable(
  "enquiry_attempts",
  {
    id: id(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    senderHash: text("sender_hash").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("enquiry_attempts_lookup").on(t.siteId, t.senderHash, t.createdAt)],
);

export const contentImportStatus = pgEnum("content_import_status", ["ready", "running", "done"]);

/** A problem with one row of an imported spreadsheet, by its row number in the spreadsheet. */
export type ImportRowProblem = { row: number; problem: string };

/** How one import run went: rows left out (`failed`), and rows added but kept as Drafts because publishing was refused. */
export type ContentImportResult = { rows: number; created: number; published: number; keptAsDraft: ImportRowProblem[]; failed: ImportRowProblem[] };

/**
 * A spreadsheet a Staff member uploaded to import Content (CONTEXT.md:
 * Content import), kept between its steps: matching columns to fields,
 * checking the rows, importing. Its rows are emptied once imported; an
 * import not run is deleted after a week.
 */
export const contentImports = pgTable(
  "content_imports",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    contentType: contentType("content_type").notNull(),
    fileName: text("file_name").notNull(),
    headers: jsonb("headers").$type<string[]>().notNull(),
    /** Emptied once imported: only the result is kept. */
    rows: jsonb("rows").$type<string[][]>().notNull(),
    /** Each row's number in the spreadsheet, for naming the rows with problems. */
    rowNumbers: jsonb("row_numbers").$type<number[]>().notNull().default([]),
    /** Field key → column index, once chosen. */
    columns: jsonb("columns").$type<Record<string, number>>(),
    publish: boolean("publish").notNull().default(false),
    status: contentImportStatus("status").notNull().default("ready"),
    result: jsonb("result").$type<ContentImportResult>(),
    createdBy: uuid("created_by").references(() => staff.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("content_imports_artist_created").on(t.artistId, t.createdAt)],
);

/**
 * An Artist's Bandsintown connection (src/content/bandsintown.ts): the
 * Artist as Bandsintown names it and the API key from Bandsintown for
 * Artists (encrypted), and how the last sync went.
 */
export const bandsintownConnections = pgTable("bandsintown_connections", {
  artistId: uuid("artist_id")
    .primaryKey()
    .references(() => artists.id, { onDelete: "cascade" }),
  /** The Artist's name or "id_123" on Bandsintown. */
  bandsintownArtist: text("bandsintown_artist").notNull(),
  /** Null once disconnected: the row stays so its seen events (and deleted Gigs) are remembered on reconnecting. */
  apiKeyEncrypted: text("api_key_encrypted"),
  /** Whether new Gigs from Bandsintown go live at once, or wait as Drafts. */
  publishNew: boolean("publish_new").notNull().default(true),
  /** Every Bandsintown event id ever synced, so a Gig Staff delete isn't added back. */
  seenEventIds: jsonb("seen_event_ids").$type<string[]>().notNull().default([]),
  lastSyncedAt: timestamp("last_synced_at", { withTimezone: true }),
  /** The last sync's refusal, as a WorkspaceError code, or null when it worked. */
  lastSyncError: text("last_sync_error"),
  lastSyncCounts: jsonb("last_sync_counts").$type<{ added: number; updated: number; held: number }>(),
  connectedBy: uuid("connected_by").references(() => staff.id, { onDelete: "set null" }),
  createdAt: createdAt(),
});

export const billingInterval = pgEnum("billing_interval", ["month", "year"]);

/**
 * How a Workspace pays (src/billing): its Stripe customer and subscription,
 * once its owner has added payment details. The subscription's quantity is
 * the Workspace's billed Sites, kept in step as Sites come and go.
 */
export const billingAccounts = pgTable("billing_accounts", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  interval: billingInterval("interval").notNull().default("month"),
  stripeCustomerId: text("stripe_customer_id"),
  stripeSubscriptionId: text("stripe_subscription_id"),
  /** Stripe's subscription status (active, past_due, canceled...), or null before payment details are added. */
  status: text("status"),
  /** When Stripe made the event that set `status`: older events arriving late are ignored (#273). */
  statusAt: timestamp("status_at", { withTimezone: true }),
  /** The billed Sites (every Plan) last sent to Stripe. */
  quantity: integer("quantity"),
  /** The billed Plus Sites last sent to Stripe, as the Plus add-on. */
  plusQuantity: integer("plus_quantity"),
  /** The billed Pro Sites last sent to Stripe, as the Pro add-on. */
  proQuantity: integer("pro_quantity"),
  updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
});

/**
 * How many times anything a Site shows has changed, per Artist (#152): kept by database triggers on
 * every table a Site page reads (drizzle/0043), so no way of changing a page can forget to say so.
 * Site pages are cached under it (src/sites/page-cache.ts). No foreign key: rows are written while
 * an Artist's rows are being deleted with it.
 */
export const artistCacheVersions = pgTable("artist_cache_versions", {
  artistId: uuid("artist_id").primaryKey(),
  version: bigint("version", { mode: "number" }).notNull().default(0),
});

/**
 * Which media items each Content item, the profile, a Line-up member and each Page use, live or in a
 * Draft (#154): kept by database triggers (drizzle/0047) from every media id the row mentions, so
 * "is this used?" is one indexed lookup. `sourceKind` is a Content type, "profile", "lineup-member"
 * or "page"; `sourceId` is the item's id (the Artist's for the profile).
 */
export const mediaUsage = pgTable(
  "media_usage",
  {
    mediaId: uuid("media_id")
      .notNull()
      .references(() => media.id, { onDelete: "cascade" }),
    sourceKind: text("source_kind").notNull(),
    sourceId: uuid("source_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.mediaId, t.sourceKind, t.sourceId] }), index("media_usage_source").on(t.sourceKind, t.sourceId)],
);

/**
 * Needs attention (#121, #155): the published Content items (scheduled ones too) and Pages of an Artist that break
 * the publish rules, kept
 * so the list filter is one indexed query. No foreign keys: rows are written from triggers while an Artist's
 * Content is being deleted, and the artists trigger clears them afterwards.
 */
export const attentionFlags = pgTable(
  "attention_flags",
  {
    sourceKind: text("source_kind").notNull(),
    sourceId: uuid("source_id").notNull(),
    artistId: uuid("artist_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.sourceKind, t.sourceId] }), index("attention_flags_artist").on(t.artistId, t.sourceKind)],
);

/** Items whose stored Needs attention may be out of date: marked by triggers on every change to them or the media they show. */
export const attentionDirty = pgTable(
  "attention_dirty",
  {
    sourceKind: text("source_kind").notNull(),
    sourceId: uuid("source_id").notNull(),
    artistId: uuid("artist_id").notNull(),
  },
  (t) => [primaryKey({ columns: [t.sourceKind, t.sourceId] }), index("attention_dirty_artist").on(t.artistId, t.sourceKind)],
);

/** Which rules version an Artist's stored Needs attention was worked out under, per kind; none or older means work it all out again. */
export const attentionChecks = pgTable(
  "attention_checks",
  {
    artistId: uuid("artist_id").notNull(),
    sourceKind: text("source_kind").notNull(),
    rulesVersion: integer("rules_version").notNull(),
  },
  (t) => [primaryKey({ columns: [t.artistId, t.sourceKind] })],
);

/** The networks Band CMS posts to (CONTEXT.md: Social account). Never X. */
export const socialNetwork = pgEnum("social_network", ["facebook", "instagram", "tiktok"]);
export type SocialNetwork = (typeof socialNetwork.enumValues)[number];

/**
 * An Artist's connected Social account (src/social/accounts.ts): its
 * Facebook Page, Instagram professional account or TikTok account, with the
 * token Band CMS posts with, stored encrypted (src/security/secrets.ts).
 * One per network per Artist.
 */
export const socialAccounts = pgTable(
  "social_accounts",
  {
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    network: socialNetwork("network").notNull(),
    /** The network's id for the account: the Page id, Instagram user id or TikTok open id. */
    externalId: text("external_id").notNull(),
    /** What Staff know it by: the Page's name or the @handle. */
    name: text("name").notNull(),
    accessTokenEncrypted: text("access_token_encrypted").notNull(),
    /** TikTok only: the token that gets a new access token when it runs out (a day), itself good for a year; encrypted. */
    refreshTokenEncrypted: text("refresh_token_encrypted"),
    /** When the token stops working; null for tokens that don't expire by time (Facebook Page tokens). */
    tokenExpiresAt: timestamp("token_expires_at", { withTimezone: true }),
    /** Set when the network refused the token, so Staff must connect again. */
    needsReconnectSince: timestamp("needs_reconnect_since", { withTimezone: true }),
    connectedBy: uuid("connected_by").references(() => staff.id, { onDelete: "set null" }),
    connectedAt: timestamp("connected_at", { withTimezone: true }).notNull().defaultNow(),
    /** Whether the publish screen ticks this account for a new Social post (the Artist's default networks). */
    postByDefault: boolean("post_by_default").notNull().default(true),
  },
  (t) => [primaryKey({ columns: [t.artistId, t.network] })],
);

/**
 * A Social account connection under way (src/social/accounts.ts): made when
 * Staff press Connect, keyed by a hash of the OAuth state, holding what the
 * network sent back (encrypted) until Staff pick which account is the Artist's.
 * Gone after an hour.
 */
export const socialConnections = pgTable("social_connections", {
  stateHash: text("state_hash").primaryKey(),
  artistId: uuid("artist_id")
    .notNull()
    .references(() => artists.id, { onDelete: "cascade" }),
  staffId: uuid("staff_id")
    .notNull()
    .references(() => staff.id, { onDelete: "cascade" }),
  /** "meta" covers Facebook and Instagram together. */
  provider: text("provider").notNull(),
  /** The accounts the network offered, as encrypted JSON, once Staff come back from it. */
  offeredEncrypted: text("offered_encrypted"),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (t) => [index("social_connections_artist").on(t.artistId), index("social_connections_staff").on(t.staffId)]);

/**
 * A Social post (CONTEXT.md: Social post, src/social/posts.ts): one live
 * Content item sent to some of the Artist's Social accounts, linking to it
 * on one of the Artist's Sites. Each network it goes to is a target.
 */
export const socialPosts = pgTable(
  "social_posts",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    contentType: text("content_type").$type<ContentType>().notNull(),
    itemId: uuid("item_id").notNull(),
    /** What the item was called when posted, for the social log (the item may be deleted later). */
    itemTitle: text("item_title").notNull(),
    /** The Site the post links to; the link itself is kept as sent. */
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    link: text("link"),
    /** When it goes (or went); later than its creation when scheduled. */
    sendAt: timestamp("send_at", { withTimezone: true }).notNull(),
    /** When a run took it to send, so two runs never send it twice; null until then. */
    claimedAt: timestamp("claimed_at", { withTimezone: true }),
    createdBy: uuid("created_by").references(() => staff.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("social_posts_artist").on(t.artistId, t.createdAt), index("social_posts_due").on(t.sendAt).where(sql`${t.claimedAt} is null`)],
);

export const socialPostStatus = pgEnum("social_post_status", ["waiting", "sent", "failed", "cancelled"]);
export type SocialPostStatus = (typeof socialPostStatus.enumValues)[number];

/** What a TikTok post's poster chose, as TikTok requires them to (src/social/tiktok.ts). */
export type TikTokChoices = {
  /** One of the privacy levels TikTok offered the account, such as PUBLIC_TO_EVERYONE or SELF_ONLY. */
  privacyLevel: string;
  allowComment: boolean;
  /** Videos only. */
  allowDuet: boolean;
  allowStitch: boolean;
  /** Commercial content: promotes the band itself ("Promotional content"). */
  yourBrand: boolean;
  /** Commercial content: a paid partnership with someone else ("Paid partnership"). */
  brandedContent: boolean;
};

/** One network a Social post goes to, with its own text and what came of it. */
export const socialPostTargets = pgTable(
  "social_post_targets",
  {
    postId: uuid("post_id")
      .notNull()
      .references(() => socialPosts.id, { onDelete: "cascade" }),
    network: socialNetwork("network").notNull(),
    text: text("text").notNull(),
    /** The image sent with it, from the media library; null for none. */
    imageId: uuid("image_id").references(() => media.id, { onDelete: "set null" }),
    /** Where the network fetches the image from: the image as a JPEG on the linked Site. */
    imageUrl: text("image_url"),
    /** TikTok only: the uploaded video sent instead of the image (a Video gallery's first upload); null for none. */
    videoId: uuid("video_id").references(() => media.id, { onDelete: "set null" }),
    /** TikTok only: the choices TikTok asks the poster to make (src/social/tiktok.ts). */
    tiktok: jsonb("tiktok").$type<TikTokChoices>(),
    status: socialPostStatus("status").notNull().default("waiting"),
    /** The live post on the network, once sent. */
    externalUrl: text("external_url"),
    /** Why the network refused it, in its own words, for Staff. */
    failure: text("failure"),
    sentAt: timestamp("sent_at", { withTimezone: true }),
  },
  (t) => [primaryKey({ columns: [t.postId, t.network] })],
);

/**
 * A Social post an Artist contributor set up with a Draft that needs
 * Approval (src/social/requests.ts): it waits with the item's Approval and is
 * sent (or scheduled) when owners or Editors approve it; sending the Draft
 * back drops it, and it goes with the Approval otherwise.
 */
export const socialPostRequests = pgTable(
  "social_post_requests",
  {
    /** The Approval it waits with: gone with it, when the item is published, deleted or its Draft changes. */
    approvalId: uuid("approval_id")
      .primaryKey()
      .references(() => approvals.id, { onDelete: "cascade" }),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    contentType: text("content_type").$type<ContentType>().notNull(),
    itemId: uuid("item_id").notNull(),
    networks: socialNetwork("networks").array().notNull(),
    /** Text per network as the contributor left it; empty ones are drafted from the item when it goes. */
    texts: jsonb("texts").$type<Partial<Record<SocialNetwork, string>>>().notNull().default({}),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    /** When to post it; null for as soon as it is approved. */
    sendAt: timestamp("send_at", { withTimezone: true }),
    requestedBy: uuid("requested_by").references(() => staff.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("social_post_requests_artist").on(t.artistId), index("social_post_requests_item").on(t.itemId)],
);

/**
 * One of an Artist's recent Instagram posts, copied for the Social feed
 * Component (CONTEXT.md: Social feed, src/social/feed.ts): its image is
 * stored as WebP and served by the Site, so nothing loads from Instagram.
 * Refreshed every few hours; only the newest few are kept.
 */
export const socialFeedPosts = pgTable(
  "social_feed_posts",
  {
    id: id(),
    artistId: uuid("artist_id")
      .notNull()
      .references(() => artists.id, { onDelete: "cascade" }),
    /** Instagram's id for the post. */
    externalId: text("external_id").notNull(),
    caption: text("caption").notNull().default(""),
    /** IMAGE, VIDEO or CAROUSEL_ALBUM, as Instagram says; a video shows as its cover image. */
    mediaType: text("media_type").notNull(),
    permalink: text("permalink").notNull(),
    postedAt: timestamp("posted_at", { withTimezone: true }).notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    fetchedAt: timestamp("fetched_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [uniqueIndex("social_feed_posts_artist_external").on(t.artistId, t.externalId), index("social_feed_posts_artist_posted").on(t.artistId, t.postedAt)],
);

/**
 * Site analytics (#189, ADR 0009): cookie-free counts of what visitors do on Plus Sites, per Site and
 * UK day, in src/analytics. No visitor identity is kept beyond the day: see analyticsVisitors.
 */

/** Each UK day's random salt for visitor hashes; deleted once the day is over, so a hash can't be worked back or matched across days. */
export const analyticsSalts = pgTable("analytics_salts", {
  day: date("day").primaryKey(),
  salt: text("salt").notNull(),
});

/** Which visitors (salted hashes of IP address and browser) were already counted on a Site today; only today's are kept. */
export const analyticsVisitors = pgTable(
  "analytics_visitors",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    visitorHash: text("visitor_hash").notNull(),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.day, t.visitorHash] }), index("analytics_visitors_day").on(t.day)],
);

/** A Site's page views and visitors on one UK day: the daily totals, kept. */
export const analyticsDays = pgTable(
  "analytics_days",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    pageViews: integer("page_views").notNull().default(0),
    visitors: integer("visitors").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.day] })],
);

/** Page views of each address of a Site on one UK day. */
export const analyticsPages = pgTable(
  "analytics_pages",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    path: text("path").notNull(),
    views: integer("views").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.day, t.path] })],
);

/** Page views arriving from each other website (by host name) on one UK day. */
export const analyticsReferrers = pgTable(
  "analytics_referrers",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    source: text("source").notNull(),
    views: integer("views").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.day, t.source] })],
);

/** How many times visitors did each action (src/analytics/actions.ts) on a Site on one UK day (#190). */
export const analyticsActions = pgTable(
  "analytics_actions",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    action: text("action").notNull(),
    count: integer("count").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.day, t.action] })],
);

/** Page views arriving from the link in a Social post, per post and network, on one UK day (#190). */
export const analyticsSocialVisits = pgTable(
  "analytics_social_visits",
  {
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    day: date("day").notNull(),
    postId: uuid("post_id")
      .notNull()
      .references(() => socialPosts.id, { onDelete: "cascade" }),
    network: socialNetwork("network").notNull(),
    visits: integer("visits").notNull().default(0),
  },
  (t) => [primaryKey({ columns: [t.siteId, t.day, t.postId, t.network] }), index("analytics_social_visits_post").on(t.postId)],
);

/** A look the AI site creator offers (CONTEXT.md: Design direction): a Base template, and the whole look as CSS for it (ADR 0011). */
/** A brief image ticked "use on the Site" placed by a Design direction: it goes in the first picture setting (Hero banner or Image) on the Page at `path`. */
export type Placement = { mediaId: string; path: string };

export type DirectionLook = {
  /** A Base template id (src/templates/base-templates.ts). */
  templateId: string;
  /** Written against the published class names (docs/site-css.md); shown after the template's own custom CSS. */
  css: string;
  /** The creator's few words on the look, for the Designer. */
  summary: string;
  /** Brief images ticked "use on the Site" that the look places. */
  placements?: Placement[];
};

/**
 * One Site's work with the AI site creator (CONTEXT.md: Design session): its
 * Design brief, the Design directions offered, and which one the Site was
 * built from. Nothing in it is live until the Designer publishes.
 */
export const designSessions = pgTable(
  "design_sessions",
  {
    id: id(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => staff.id, { onDelete: "set null" }),
    brief: text("brief").notNull(),
    /** Why no directions came back: "refused" (the model declined) or "failed" (no usable answer). */
    failure: text("failure"),
    /** The direction the Site's Drafts were last built from, and when. */
    builtDirectionId: uuid("built_direction_id"),
    builtAt: timestamp("built_at", { withTimezone: true }),
    /** A session that refines the Site as it already is, with no brief or directions (on the Pro Plan, #216). */
    refinesSite: boolean("refines_site").notNull().default(false),
    createdAt: createdAt(),
  },
  (t) => [index("design_sessions_site").on(t.siteId)],
);

/** A Design direction offered in a Design session: one of the first three, or a mix the Designer asked for. */
export const designDirections = pgTable(
  "design_directions",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => designSessions.id, { onDelete: "cascade" }),
    /** 1, 2, 3 for the first directions; mixes follow. */
    number: integer("number").notNull(),
    templateId: text("template_id").notNull(),
    css: text("css").notNull(),
    summary: text("summary").notNull(),
    /** What the Designer asked for, for a mix; null for the first directions. */
    mixRequest: text("mix_request"),
    placements: jsonb("placements").$type<Placement[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("design_directions_session_number").on(t.sessionId, t.number)],
);

/**
 * An image the Designer added to a Design brief, with their note on what to
 * take from it (#208). The bytes are kept privately with the session, never
 * served to visitors; one ticked "use on the Site" is also copied into the
 * Artist's media library (`mediaId`), and only those may be placed on the Site.
 */
export const designBriefImages = pgTable(
  "design_brief_images",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => designSessions.id, { onDelete: "cascade" }),
    /** 1, 2, 3... as the Designer added them. */
    number: integer("number").notNull(),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    note: text("note").notNull().default(""),
    mediaId: uuid("media_id").references(() => media.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("design_brief_images_session_number").on(t.sessionId, t.number)],
);

/** A reference site's pictures, kept with its session: a captured width or an uploaded screenshot. */
export type ReferenceShotKept = { view: "desktop" | "phone" | "upload"; mediaType: "image/jpeg" | "image/png" | "image/webp" | "image/gif" };

/**
 * A reference site in a Design brief (#209): its address and the Designer's
 * note on what to take from it, with screenshots captured by Band CMS or
 * uploaded by the Designer. Only the screenshots reach the model.
 * "waiting": it could not be captured and the Designer is asked for screenshots;
 * "left-out": the Designer carried on without it.
 */
export const designReferenceSites = pgTable(
  "design_reference_sites",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => designSessions.id, { onDelete: "cascade" }),
    number: integer("number").notNull(),
    url: text("url").notNull(),
    note: text("note").notNull().default(""),
    status: text("status", { enum: ["captured", "uploaded", "waiting", "left-out"] }).notNull(),
    shots: jsonb("shots").$type<ReferenceShotKept[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("design_reference_sites_session_number").on(t.sessionId, t.number)],
);

/** How a Design step left the Site's Drafts, kept so the step can be undone: each Page's Draft before it (null: none), and the Site's custom CSS. */
export type DesignStepBefore = { customCss: string; pages: { pageId: string; draft: PageDraft | null }[] };

/**
 * Artist profile text the creator proposed in a step (#214); null fields are
 * left as they are. The profile is live on save, so nothing changes until a
 * person who may edit it accepts.
 */
export type ProfileProposal = {
  shortBio: string | null;
  /** As typed: paragraphs separated by blank lines, "## " for headings. */
  longBio: string | null;
  genre: string | null;
  answer: "accepted" | "declined" | null;
  answeredBy: string | null;
};

/** What a step keeps of its aim (#212): which Component, what it was called, where, and the part pointed at. */
export type StoredAim = { componentId: string; name: string; path: string; part: string | null };

/**
 * One step of refining a built Design session (CONTEXT.md: Design session):
 * the Designer's suggestion, what the creator answered, and what the Site's
 * Drafts held before it, for Undo. Only one step of a session works at a time.
 */
/** What a design step is taken from: a built Site's free steps (#297), the design sprint's 30 days, the Pro Plan's steps this month (#216), or a step pack (#217). */
export type StepSource = "free" | "creator" | "pro" | "pack";

export const designSteps = pgTable(
  "design_steps",
  {
    id: id(),
    sessionId: uuid("session_id")
      .notNull()
      .references(() => designSessions.id, { onDelete: "cascade" }),
    /** 1, 2, 3... in the session. */
    number: integer("number").notNull(),
    createdBy: uuid("created_by").references(() => staff.id, { onDelete: "set null" }),
    suggestion: text("suggestion").notNull(),
    /** Names of the pictures sent with it; the pictures themselves are not kept. */
    fileNames: jsonb("file_names").$type<string[]>().notNull().default([]),
    /** The part of a Page the Designer aimed the suggestion at (#212), if any. */
    aim: jsonb("aim").$type<StoredAim>(),
    /** News posts the creator started as Drafts in this step (#214). */
    newsPostIds: jsonb("news_post_ids").$type<string[]>().notNull().default([]),
    /** Artist profile text the creator proposed, waiting for a person to accept (#214). */
    profileProposal: jsonb("profile_proposal").$type<ProfileProposal>(),
    /** "working" while the creator thinks, "asking" while it waits on its Creator asks (#300), then "done" or "failed". */
    status: text("status").notNull().default("working"),
    /** What the step was taken from (null for steps from before #216: the creator's). */
    allowance: text("allowance").$type<StepSource>(),
    /** The step pack it was taken from (#217), when `allowance` is "pack". */
    packId: uuid("pack_id").references((): AnyPgColumn => aiPurchases.id, { onDelete: "set null" }),
    /** What the creator says it changed, shown in the chat. */
    reply: text("reply"),
    /** Why it failed: "refused", "failed", or "changed" (its CSS would have undone a hand edit made meanwhile). */
    failure: text("failure"),
    before: jsonb("before").$type<DesignStepBefore>(),
    undoneAt: timestamp("undone_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("design_steps_session_number").on(t.sessionId, t.number),
    // One step at a time per session, so a second submit can't start another.
    uniqueIndex("design_steps_one_working").on(t.sessionId).where(sql`status = 'working'`),
  ],
);

/**
 * A Get help request a Staff member sent from the admin (issue #218): kept so
 * a request whose email failed is not lost, and to limit how many one Staff
 * member sends an hour. Workspace, Site, admin page and Plan are as they were
 * when sent.
 */
export const helpStatus = pgEnum("help_status", ["new", "waiting", "closed"]);

export const helpRequests = pgTable(
  "help_requests",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    staffId: uuid("staff_id").references(() => staff.id, { onDelete: "set null" }),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    /** The admin path the Staff member asked from, such as /midnight-mango/sites/<id>/theme. */
    page: text("page").notNull().default(""),
    /** The Site's Plan when sent; null when the request is about no one Site. */
    plan: text("plan"),
    priority: boolean("priority").notNull().default(false),
    message: text("message").notNull(),
    emailStatus: text("email_status").notNull().default("failed"),
    /** Where it stands in the Platform admin's Help requests inbox (#276). */
    status: helpStatus("status").notNull().default("new"),
    /** Since when the customer has been waiting for a reply: sent, or their last reply; null once answered. A reply is due 1 or 3 working days after. */
    awaitingSince: timestamp("awaiting_since", { withTimezone: true }).defaultNow(),
    /** The tag in the reply-to address of Band CMS's replies, so the customer's email reply threads back (#276). */
    replyKey: text("reply_key").unique(),
    createdAt: createdAt(),
  },
  (t) => [
    index("help_requests_staff_time").on(t.staffId, t.createdAt),
    index("help_requests_workspace").on(t.workspaceId),
    index("help_requests_inbox").on(t.status, t.priority, t.awaitingSince),
  ],
);

/** A help request's state (#276): new or answered by the customer, waiting on the customer, or closed. */
export type HelpStatus = (typeof helpStatus.enumValues)[number];

/**
 * The conversation on a help request after the first message (#276):
 * Band CMS's replies, sent from the Platform admin by email, and the
 * customer's, by email reply or from Get help.
 */
export const helpMessages = pgTable(
  "help_messages",
  {
    id: id(),
    helpRequestId: uuid("help_request_id")
      .notNull()
      .references(() => helpRequests.id, { onDelete: "cascade" }),
    fromCustomer: boolean("from_customer").notNull(),
    /** Who at Band CMS replied; null for the customer's messages, or once they've left. */
    platformStaffId: uuid("platform_staff_id").references(() => platformStaff.id, { onDelete: "set null" }),
    /** The name shown with it, kept as it was when sent. */
    authorName: text("author_name").notNull(),
    body: text("body").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("help_messages_request_time").on(t.helpRequestId, t.createdAt)],
);

export const aiPurchaseKind = pgEnum("ai_purchase_kind", ["creator", "steps"]);
/** What an AI purchase buys: the creator (#215) or a step pack (#217). */
export type AiPurchaseKind = (typeof aiPurchaseKind.enumValues)[number];
export const aiPurchaseStatus = pgEnum("ai_purchase_status", ["pending", "paid", "free"]);

/**
 * Paying for the AI site creator (#215): the one-off £149 that builds a Site
 * from a Design direction and opens 30 days of steps. A Workspace owner pays
 * on a Stripe Checkout page ("pending" until Stripe says it is paid); "free"
 * is one we give, as for the pilot. The 30 days run from `activeFrom`, when
 * it was paid or given. A step pack (#217, kind "steps") is bought the same
 * way: 25 more steps, kept for 12 months from `activeFrom`.
 */
export const aiPurchases = pgTable(
  "ai_purchases",
  {
    id: id(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    kind: aiPurchaseKind("kind").notNull(),
    status: aiPurchaseStatus("status").notNull(),
    /** The Stripe Checkout that takes the payment; null for one we give. */
    checkoutId: text("checkout_id").unique(),
    startedBy: uuid("started_by").references(() => staff.id, { onDelete: "set null" }),
    activeFrom: timestamp("active_from", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("ai_purchases_site").on(t.siteId)],
);

/** A Designer asking the Workspace's owners to pay for the AI site creator (#215) or a step pack (#217) on a Site: kept so asks can be limited, per kind. */
export const aiPurchaseAsks = pgTable(
  "ai_purchase_asks",
  {
    id: id(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    askedBy: uuid("asked_by").references(() => staff.id, { onDelete: "set null" }),
    buying: aiPurchaseKind("buying").notNull().default("creator"),
    createdAt: createdAt(),
  },
  (t) => [index("ai_purchase_asks_site_time").on(t.siteId, t.createdAt)],
);

export const platformRole = pgEnum("platform_role", ["owner", "support"]);
/** What a Platform staff member may do (CONTEXT.md: Platform owner, Platform support). */
export type PlatformRole = (typeof platformRole.enumValues)[number];

/**
 * A person at Band CMS who signs in to the Platform admin (CONTEXT.md:
 * Platform staff). Never Staff of a Workspace: the two kinds of account share
 * nothing (ADR 0012).
 */
export const platformStaff = pgTable(
  "platform_staff",
  {
    id: id(),
    /** Always stored lower-case (enforced). */
    email: text("email").notNull().unique(),
    name: text("name").notNull(),
    role: platformRole("role").notNull(),
    /** The authenticator-app secret, encrypted (src/security/secrets.ts). Null until one is set up. */
    totpSecret: text("totp_secret"),
    /** The last 30-second step a code was accepted for, so no code works twice. */
    totpLastStep: bigint("totp_last_step", { mode: "number" }),
    createdAt: createdAt(),
  },
  (t) => [check("platform_staff_email_lower_case", sql`${t.email} = lower(${t.email})`)],
);

/** A passkey a Platform staff member signs in with as their second step. */
export const platformPasskeys = pgTable(
  "platform_passkeys",
  {
    id: id(),
    staffId: uuid("staff_id")
      .notNull()
      .references(() => platformStaff.id, { onDelete: "cascade" }),
    /** The credential id, base64url. */
    credentialId: text("credential_id").notNull().unique(),
    /** The COSE public key, base64url. */
    publicKey: text("public_key").notNull(),
    counter: bigint("counter", { mode: "number" }).notNull().default(0),
    transports: jsonb("transports").$type<string[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [index("platform_passkeys_staff").on(t.staffId)],
);

/** An emailed Platform admin sign-in link: the first of the two steps. Only a hash of its token is kept. */
export const platformSignInLinks = pgTable(
  "platform_sign_in_links",
  {
    id: id(),
    staffId: uuid("staff_id")
      .notNull()
      .references(() => platformStaff.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    usedAt: timestamp("used_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("platform_sign_in_links_staff_time").on(t.staffId, t.createdAt)],
);

export const platformSessionStage = pgEnum("platform_session_stage", ["second-step", "signed-in"]);

/**
 * A Platform admin session. It starts at the "second-step" stage when an
 * emailed link is used, and is signed in only once a passkey or
 * authenticator code is given. Only a hash of its token is kept.
 */
export const platformSessions = pgTable(
  "platform_sessions",
  {
    id: id(),
    staffId: uuid("staff_id")
      .notNull()
      .references(() => platformStaff.id, { onDelete: "cascade" }),
    tokenHash: text("token_hash").notNull().unique(),
    stage: platformSessionStage("stage").notNull().default("second-step"),
    /** The passkey challenge this session was last given, base64url. */
    challenge: text("challenge"),
    /** An authenticator-app secret being set up, encrypted, until its first code is given. */
    pendingTotpSecret: text("pending_totp_secret"),
    /** Wrong authenticator codes given at the second step; the session ends at 5. */
    failedCodes: integer("failed_codes").notNull().default(0),
    expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("platform_sessions_staff").on(t.staffId)],
);

/**
 * The Platform log (CONTEXT.md): every change made in the Platform admin, who
 * made it and why. Append-only: a trigger (drizzle/*_platform_log.sql) refuses any update,
 * and any delete of an entry less than 6 years old. Names are copied in, and
 * the Workspace is not a foreign key, so an entry outlives the Platform staff
 * member and the Workspace it is about.
 */
export const platformLog = pgTable(
  "platform_log",
  {
    id: id(),
    at: timestamp("at", { withTimezone: true }).notNull().defaultNow(),
    /** Who made the change; null for a script or a job (`actorName` says which). */
    platformStaffId: uuid("platform_staff_id"),
    actorName: text("actor_name").notNull(),
    /** The Workspace the change is about, if one; kept after the Workspace is deleted. */
    workspaceId: uuid("workspace_id"),
    workspaceName: text("workspace_name"),
    /** What kind of change, such as "staff.added" or "site.free_until_set" (PLATFORM_LOG_KINDS). */
    kind: text("kind").notNull(),
    /** What changed, in plain words for Platform staff. */
    summary: text("summary").notNull(),
    /** The same, in plain words for the Workspace's owners; null when owners don't see it. */
    ownerSummary: text("owner_summary"),
    reason: text("reason"),
    /** Ids and values behind the summary, for looking into later. */
    details: jsonb("details").$type<Record<string, unknown>>().notNull().default({}),
  },
  (t) => [index("platform_log_at").on(t.at), index("platform_log_workspace_at").on(t.workspaceId, t.at), index("platform_log_staff_at").on(t.platformStaffId, t.at)],
);

/**
 * A New Site wizard in progress (CONTEXT.md: New Site wizard, #292): the
 * answers given so far, saved as each step is sent so the Designer can leave
 * and come back. Nothing is made as a Site, Artist or media item until an
 * owner builds a direction; until then this row is all there is. The Artist
 * is one already in the Workspace, or a new one only an owner may name.
 */
export const siteWizards = pgTable(
  "site_wizards",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    createdBy: uuid("created_by").references(() => staff.id, { onDelete: "set null" }),
    /** The Artist the Site is for, when it is one already in the Workspace. */
    artistId: uuid("artist_id").references(() => artists.id, { onDelete: "cascade" }),
    /** The name of a new Artist, made when the Site is built (owners only). */
    newArtistName: text("new_artist_name"),
    /** The Site a redesign is for (#301): run from its Look screen, building puts the direction in its Drafts instead of making a Site. One open redesign per Site. */
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "cascade" }),
    /** The kind of music, in the Designer's words, for the creator. */
    genre: text("genre").notNull().default(""),
    /** What the Site is for (SITE_PURPOSES in src/wizard/site-features.ts); null until that step is answered. */
    purpose: text("purpose"),
    /** The features ticked (src/wizard/site-features.ts); null until that step is answered. */
    features: jsonb("features").$type<string[]>(),
    brief: text("brief").notNull().default(""),
    /** The design questions the AI site creator asked (src/wizard/design-questions.ts, #294); null until asked. */
    questions: jsonb("questions").$type<DesignQuestion[]>(),
    /** Core topics the brief already answered, so not asked. */
    questionsSkipped: jsonb("questions_skipped").$type<string[]>().notNull().default([]),
    /** A fingerprint of the answers the questions were asked from: when it no longer matches, they can be asked again. */
    questionsFor: text("questions_for"),
    /** How many times questions were asked (each a model call), capped per wizard. */
    questionRuns: integer("question_runs").notNull().default(0),
    /** The Designer's answers by question id: an answer's index, or "you-choose". */
    questionAnswers: jsonb("question_answers").$type<Record<string, number | "you-choose">>().notNull().default({}),
    /** When the Designer last confirmed their answers on Check your answers. */
    checkedAt: timestamp("checked_at", { withTimezone: true }),
    /** Sets of Design directions asked for (#295), capped per wizard; a set the model failed to give is not counted. */
    directionRounds: integer("direction_rounds").notNull().default(0),
    /** Mixes and Site wireframe swaps made from the directions (#295), capped per wizard. */
    directionMixes: integer("direction_mixes").notNull().default(0),
    /** When a Designer last asked the owners to build a direction (#296), so they are emailed at most once an hour. */
    buildAskedAt: timestamp("build_asked_at", { withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index("site_wizards_workspace").on(t.workspaceId), index("site_wizards_artist").on(t.artistId), uniqueIndex("site_wizards_site").on(t.siteId)],
);

/** A photo for the Site given in a New Site wizard: kept with the wizard, and put in the Artist's media library only when the Site is built. */
export const siteWizardPhotos = pgTable(
  "site_wizard_photos",
  {
    id: id(),
    wizardId: uuid("wizard_id")
      .notNull()
      .references(() => siteWizards.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    createdAt: createdAt(),
  },
  (t) => [index("site_wizard_photos_wizard").on(t.wizardId)],
);

/** What the Designer likes about an inspiration image or link (src/wizard/inspiration.ts). */
export type InspirationTag = "colours" | "mood" | "type" | "layout" | "photo-style";

/**
 * An image in a New Site wizard's brief (#293): inspiration only, never put on
 * the Site, with the Designer's note and tags on what to take from it. Kept
 * with the wizard (storage key <wizard>/<id>/inspiration), not in a media library.
 */
export const siteWizardImages = pgTable(
  "site_wizard_images",
  {
    id: id(),
    wizardId: uuid("wizard_id")
      .notNull()
      .references(() => siteWizards.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    contentType: text("content_type").notNull(),
    size: integer("size").notNull(),
    note: text("note").notNull().default(""),
    tags: jsonb("tags").$type<InspirationTag[]>().notNull().default([]),
    createdAt: createdAt(),
  },
  (t) => [index("site_wizard_images_wizard").on(t.wizardId)],
);

/**
 * A reference site in a New Site wizard's brief (#293): its address, note and
 * tags, with screenshots captured by Band CMS or uploaded (statuses as for
 * design_reference_sites). At most one per wizard is the Artist's own site,
 * to match: marked only once the Designer confirms the Artist owns it, which
 * is recorded with who and when.
 */
export const siteWizardLinks = pgTable(
  "site_wizard_links",
  {
    id: id(),
    wizardId: uuid("wizard_id")
      .notNull()
      .references(() => siteWizards.id, { onDelete: "cascade" }),
    url: text("url").notNull(),
    note: text("note").notNull().default(""),
    tags: jsonb("tags").$type<InspirationTag[]>().notNull().default([]),
    status: text("status", { enum: ["captured", "uploaded", "waiting", "left-out"] }).notNull(),
    shots: jsonb("shots").$type<ReferenceShotKept[]>().notNull().default([]),
    ownSite: boolean("own_site").notNull().default(false),
    ownSiteConfirmedBy: uuid("own_site_confirmed_by").references(() => staff.id, { onDelete: "set null" }),
    ownSiteConfirmedAt: timestamp("own_site_confirmed_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [index("site_wizard_links_wizard").on(t.wizardId), uniqueIndex("site_wizard_links_one_own_site").on(t.wizardId).where(sql`${t.ownSite}`)],
);

/** A picture beside a design question's answer: a colour palette, or the band's name set in a library font. */
export type QuestionPicture = { kind: "palette"; colours: string[] } | { kind: "type"; font: string };

/** One design question in the New Site wizard (#294): a core topic or one of the AI site creator's own. */
export type DesignQuestion = { id: string; topic: string; question: string; answers: { label: string; picture: QuestionPicture | null }[] };

/** One Page's wireframe in a wizard's Design direction: the kind of Page and the Page wireframe chosen for it (src/wireframes). */
export type DirectionPage = { kind: string; wireframe: string };

/**
 * A Design direction offered in a New Site wizard (#295, ADR 0014): a Site
 * wireframe, a Page wireframe for each Page the features need, and the
 * Site's whole look as custom CSS, with the creator's name and why line.
 * "offered" came in a set of three, "match" is the one faithful version of
 * the Artist's own site, "mix" mixes others as the Designer asked, and
 * "swap" is another with its Site wireframe swapped (no model call).
 */
export const siteWizardDirections = pgTable(
  "site_wizard_directions",
  {
    id: id(),
    wizardId: uuid("wizard_id")
      .notNull()
      .references(() => siteWizards.id, { onDelete: "cascade" }),
    /** Shown as "Direction <number>", counting from 1 in each wizard. */
    number: integer("number").notNull(),
    origin: text("origin", { enum: ["offered", "match", "mix", "swap"] }).notNull(),
    /** Which set of directions it came in (offered and match), counting from 1. */
    round: integer("round"),
    name: text("name").notNull(),
    why: text("why").notNull(),
    siteWireframe: text("site_wireframe").notNull(),
    pages: jsonb("pages").$type<DirectionPage[]>().notNull(),
    css: text("css").notNull(),
    /** A mix: what the Designer asked for. A swap: which direction it came from, in words. */
    asked: text("asked"),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("site_wizard_directions_number").on(t.wizardId, t.number)],
);

/**
 * A Workspace's Support access (ADR 0013): while it lasts, Platform staff may
 * View as. An owner gives it for 7 days at a time and can withdraw it.
 */
export const supportAccess = pgTable("support_access", {
  workspaceId: uuid("workspace_id")
    .primaryKey()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  givenBy: uuid("given_by").references(() => staff.id, { onDelete: "set null" }),
  givenAt: timestamp("given_at", { withTimezone: true }).notNull().defaultNow(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
});

/**
 * One View as (ADR 0013): Platform staff seeing a Workspace's admin as an
 * owner does, read-only. Started in the Platform admin with a one-time
 * hand-over link to the admin host, which swaps it for the session cookie.
 */
export const viewAsSessions = pgTable("view_as_sessions", {
  id: id(),
  workspaceId: uuid("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  platformStaffId: uuid("platform_staff_id")
    .notNull()
    .references(() => platformStaff.id, { onDelete: "cascade" }),
  /** The hand-over link's token, until used (a minute at most). */
  handoverHash: text("handover_hash").unique(),
  handoverExpiresAt: timestamp("handover_expires_at", { withTimezone: true }),
  /** The admin-host cookie's token, once the hand-over link is used. */
  tokenHash: text("token_hash").unique(),
  /** Without Support access: a Platform owner's emergency, with its reason. */
  emergency: boolean("emergency").notNull().default(false),
  reason: text("reason"),
  createdAt: createdAt(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
}, (t) => [index("view_as_sessions_workspace").on(t.workspaceId), index("view_as_sessions_platform_staff").on(t.platformStaffId)]);

/** What a Creator ask wants: an answer to a question, or a file (a photo). */
export type CreatorAskKind = "question" | "file";

/**
 * A Creator ask (CONTEXT.md, #300): a question or a request for a file the AI
 * site creator put to the Designer, in a refining step (which waits, then
 * carries on once every ask is answered) or in a New Site wizard (before its
 * directions). At most two per step or wizard. Open until answered, sent a
 * file, or skipped ("Skip, you choose").
 */
export const creatorAsks = pgTable(
  "creator_asks",
  {
    id: id(),
    stepId: uuid("step_id").references(() => designSteps.id, { onDelete: "cascade" }),
    wizardId: uuid("wizard_id").references(() => siteWizards.id, { onDelete: "cascade" }),
    /** 1 or 2, in the order the creator asked. */
    number: integer("number").notNull(),
    kind: text("kind").$type<CreatorAskKind>().notNull(),
    /** The question, or for a file exactly what it is for and how big, in the creator's words. */
    text: text("text").notNull(),
    /** Short answers to pick from (a question only); none for a typed answer. */
    choices: jsonb("choices").$type<string[]>().notNull().default([]),
    /** The Designer's answer, or for a file what was sent, in words for the creator. */
    answer: text("answer"),
    /** The photo sent: in the Artist's media library (a step), or a Site photo of the wizard. */
    mediaId: uuid("media_id").references(() => media.id, { onDelete: "set null" }),
    wizardPhotoId: uuid("wizard_photo_id").references(() => siteWizardPhotos.id, { onDelete: "set null" }),
    /** "Skip, you choose": the creator decides. */
    skipped: boolean("skipped").notNull().default(false),
    answeredBy: uuid("answered_by").references(() => staff.id, { onDelete: "set null" }),
    /** Null while the ask is open. */
    answeredAt: timestamp("answered_at", { withTimezone: true }),
    createdAt: createdAt(),
  },
  (t) => [
    uniqueIndex("creator_asks_step_number").on(t.stepId, t.number),
    uniqueIndex("creator_asks_wizard_number").on(t.wizardId, t.number),
    check("creator_asks_one_owner", sql`(${t.stepId} is null) <> (${t.wizardId} is null)`),
  ],
);

/**
 * Every call the AI site creator makes to the model (#277): what it used and
 * cost, by Workspace and Site, for the Platform admin's AI spend. Kept when
 * the Site goes; gone with its Workspace.
 */
export const aiCalls = pgTable(
  "ai_calls",
  {
    id: id(),
    workspaceId: uuid("workspace_id")
      .notNull()
      .references(() => workspaces.id, { onDelete: "cascade" }),
    siteId: uuid("site_id").references(() => sites.id, { onDelete: "set null" }),
    designSessionId: uuid("design_session_id").references(() => designSessions.id, { onDelete: "set null" }),
    model: text("model").notNull(),
    inputTokens: integer("input_tokens").notNull().default(0),
    outputTokens: integer("output_tokens").notNull().default(0),
    cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
    cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
    /** Millionths of a US dollar, from the price list; null when the list doesn't know the model. */
    costMicroUsd: bigint("cost_micro_usd", { mode: "number" }),
    createdAt: createdAt(),
  },
  (t) => [index("ai_calls_time").on(t.createdAt), index("ai_calls_workspace_time").on(t.workspaceId, t.createdAt)],
);

/**
 * The Platform admin's own settings (#277): one row (id 1). The monthly AI
 * budget in US dollars, which budget emails went out this month, and the
 * switch that pauses the AI site creator for everyone.
 */
export const platformSettings = pgTable(
  "platform_settings",
  {
    id: smallint("id").primaryKey().default(1),
    aiBudgetUsd: integer("ai_budget_usd"),
    /** "2026-12" and 80 or 100: the last budget email sent, so each goes once a month. */
    aiBudgetWarnedMonth: text("ai_budget_warned_month"),
    aiBudgetWarnedPercent: smallint("ai_budget_warned_percent").notNull().default(0),
    aiPausedAt: timestamp("ai_paused_at", { withTimezone: true }),
  },
  (t) => [check("platform_settings_one_row", sql`${t.id} = 1`)],
);

/**
 * Monthly recurring revenue as it stood at the end of each month (#278),
 * written by the daily billing run so the Platform admin's business numbers
 * have history: the last run of a month wins. Pence a month, ex-VAT.
 */
export const mrrSnapshots = pgTable("mrr_snapshots", {
  /** "2026-12". */
  month: text("month").primaryKey(),
  mrrPence: integer("mrr_pence").notNull(),
  payingWorkspaces: integer("paying_workspaces").notNull(),
  billedStandard: integer("billed_standard").notNull(),
  billedPlus: integer("billed_plus").notNull(),
  billedPro: integer("billed_pro").notNull(),
  takenAt: timestamp("taken_at", { withTimezone: true }).notNull().defaultNow(),
});
