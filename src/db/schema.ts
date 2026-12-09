import {
  integer,
  jsonb,
  pgTable,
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
  createdAt: createdAt(),
});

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
    /** Null while the Page is unpublished. */
    publishedAt: timestamp("published_at", { withTimezone: true }),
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
