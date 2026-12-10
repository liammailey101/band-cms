import { and, asc, eq, ilike, inArray, or, sql, type SQL } from "drizzle-orm";
import type { PgColumn } from "drizzle-orm/pg-core";
import type { Db } from "../../db/client";
import { gigs, newsPosts, pages, photoGalleries, releases, sites, videoGalleries, type ContentType } from "../../db/schema";
import { gigName } from "../../content/gig-names";
import { CONTENT_TYPES } from "../content-types";
import { listVisibleArtists, roleAllows, type Actor } from "../permissions";
import { adminPath } from "../paths";

/** One thing the admin search found: what it is, its name, whose it is, and its screen. */
export type AdminSearchResult = { kind: string; title: string; context: string; href: string };

/** Fewer letters than this find nothing: too many matches to be useful. */
export const MIN_QUERY_LENGTH = 2;
/** The most results of each kind (Pages, Gigs, News posts...) shown. */
export const PER_KIND = 20;

/** The text a Draft's title (or a Gig's venue) is kept under, beside the live column. */
const draftText = (draft: PgColumn, key: string) => sql<string | null>`${draft} ->> ${key}`;

const CONTENT_TABLES = {
  news: newsPosts,
  release: releases,
  "photo-gallery": photoGalleries,
  "video-gallery": videoGalleries,
} as const;

/**
 * The top-bar search (issue #60): Pages and Content whose title (live or in
 * its Draft; a Gig's venue or city) contains the words typed, across the
 * Artists this Staff member sees. Pages show to those who edit design, Content
 * to those who edit Content, as their screens do.
 */
export async function searchAdmin(db: Db, actor: Actor, slug: string, query: string): Promise<AdminSearchResult[]> {
  const words = query.trim();
  if (words.replace(/[%_\\]/g, "").length < MIN_QUERY_LENGTH) return [];
  const like = `%${words.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
  const artists = await listVisibleArtists(db, actor);
  const names = new Map(artists.map((a) => [a.id, a.name]));
  const allowed = (action: "edit-design" | "edit-content") => artists.filter((a) => roleAllows(a.access, action)).map((a) => a.id);
  const designs = allowed("edit-design");
  const contents = allowed("edit-content");
  const matches = (...columns: (PgColumn | SQL)[]) => or(...columns.map((c) => ilike(c, like)));
  const contentHref = (artistId: string, type: ContentType, id: string) => adminPath(slug, `/artists/${artistId}/${CONTENT_TYPES[type].section}/${id}`);

  const [foundPages, foundGigs, ...foundContent] = await Promise.all([
    designs.length === 0
      ? []
      : db
          .select({ id: pages.id, title: pages.title, draftTitle: draftText(pages.draft, "title"), siteName: sites.name, artistId: sites.artistId })
          .from(pages)
          .innerJoin(sites, eq(pages.siteId, sites.id))
          .where(and(inArray(sites.artistId, designs), matches(pages.title, pages.path, draftText(pages.draft, "title"))))
          .orderBy(asc(pages.title))
          .limit(PER_KIND),
    contents.length === 0
      ? []
      : db
          .select({ id: gigs.id, venue: gigs.venue, city: gigs.city, date: gigs.date, artistId: gigs.artistId })
          .from(gigs)
          .where(and(inArray(gigs.artistId, contents), matches(gigs.venue, gigs.city, draftText(gigs.draft, "venue"))))
          .orderBy(asc(gigs.date))
          .limit(PER_KIND),
    ...Object.entries(CONTENT_TABLES).map(([type, table]) =>
      contents.length === 0
        ? Promise.resolve([])
        : db
            .select({ id: table.id, title: table.title, draftTitle: draftText(table.draft, "title"), artistId: table.artistId })
            .from(table)
            .where(and(inArray(table.artistId, contents), matches(table.title, draftText(table.draft, "title"))))
            .orderBy(asc(table.title))
            .limit(PER_KIND)
            .then((rows) => rows.map((row) => ({ ...row, type: type as ContentType }))),
    ),
  ]);

  return [
    ...foundPages.map((p) => ({ kind: "Page", title: p.draftTitle ?? p.title, context: `${names.get(p.artistId)} · ${p.siteName}`, href: adminPath(slug, `/pages/${p.id}`) })),
    ...foundGigs.map((g) => ({ kind: CONTENT_TYPES.gig.item, title: `${gigName(g)} (${g.date})`, context: names.get(g.artistId) ?? "", href: contentHref(g.artistId, "gig", g.id) })),
    ...foundContent.flat().map((c) => ({ kind: CONTENT_TYPES[c.type].item, title: c.draftTitle ?? c.title, context: names.get(c.artistId) ?? "", href: contentHref(c.artistId, c.type, c.id) })),
  ];
}
