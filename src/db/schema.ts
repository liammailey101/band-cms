import { sql } from "drizzle-orm";
import {
  boolean,
  check,
  index,
  integer,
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

/** One management company's account (CONTEXT.md: Workspace). */
export const workspaces = pgTable("workspaces", {
  id: id(),
  name: text("name").notNull(),
  /** Label of the Workspace's admin sign-in address: `admin.<PLATFORM_DOMAIN>/<slug>`. */
  slug: text("slug").notNull().unique(),
  createdAt: createdAt(),
});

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
});

/** A signed-in admin session. Only a hash of its token is kept. */
export const staffSessions = pgTable("staff_sessions", {
  id: id(),
  staffId: uuid("staff_id")
    .notNull()
    .references(() => staff.id, { onDelete: "cascade" }),
  tokenHash: text("token_hash").notNull().unique(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

/** A solo act or band managed within a Workspace (CONTEXT.md: Artist). */
export const artists = pgTable("artists", {
  id: id(),
  workspaceId: uuid("workspace_id")
    .notNull()
    .references(() => workspaces.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  createdAt: createdAt(),
});

/** One website with its own address, belonging to an Artist (CONTEXT.md: Site). */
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
  createdAt: createdAt(),
});

/** What a Staff member may do for one Artist (CONTEXT.md: Designer, Editor). */
export const artistRole = pgEnum("artist_role", ["designer", "editor"]);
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
  (t) => [primaryKey({ columns: [t.staffId, t.artistId] })],
);

/** A Page as a Designer is editing it; the shape of `pages.draft`. */
export type PageDraft = {
  path: string;
  title: string;
  seoTitle: string | null;
  seoDescription: string | null;
  components: { id: string; type: string; props: Record<string, unknown> }[];
};

/** A single addressable page of a Site (CONTEXT.md: Page). */
export const pages = pgTable(
  "pages",
  {
    id: id(),
    siteId: uuid("site_id")
      .notNull()
      .references(() => sites.id, { onDelete: "cascade" }),
    /** URL path on the Site, always starting with "/" (the home Page is "/"). */
    path: text("path").notNull(),
    title: text("title").notNull(),
    /** Search-engine title and description of the live Page; the title falls back to `title`. */
    seoTitle: text("seo_title"),
    seoDescription: text("seo_description"),
    /** Null while the Page is unpublished. */
    publishedAt: timestamp("published_at", { withTimezone: true }),
    /**
     * Unpublished changes (CONTEXT.md: Draft): the whole Page as it will be
     * once published, or null when there are none. Visitors never see it.
     */
    draft: jsonb("draft").$type<PageDraft>(),
    createdAt: createdAt(),
  },
  (t) => [uniqueIndex("pages_site_path_unique").on(t.siteId, t.path)],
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
  createdAt: createdAt(),
});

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
  createdBy: uuid("created_by").references(() => staff.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  createdAt: createdAt(),
});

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
  (t) => [primaryKey({ columns: [t.siteId, t.staffId] })],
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
    /** Resized widths stored as WebP (images only), smallest first. */
    variants: jsonb("variants").$type<number[]>().notNull().default([]),
    uploadedBy: uuid("uploaded_by").references(() => staff.id, { onDelete: "set null" }),
    createdAt: createdAt(),
  },
  (t) => [index("media_artist_created").on(t.artistId, t.createdAt)],
);
