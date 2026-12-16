import { and, asc, eq } from "drizzle-orm";
import type { Db } from "../../db/client";
import { gigs, pages, sites, type ContentType } from "../../db/schema";
import { adminTitle, TITLED_CONTENT } from "../content-tables";
import { gigName } from "../../content/gig-names";
import { listVisibleArtists, roleAllows, type Actor } from "../permissions";
import { isUuid } from "../uuid";
import { CONTENT_TYPES } from "../content-types";
import { pathItem, pathSubject, type NavArtist } from "./admin-nav";

/**
 * What the admin shell needs for one screen: the Artists this Staff member
 * sees, the one the screen is about (or their only one), and whether they
 * approve for any Artist.
 */
export async function shellContext(db: Db, actor: Actor, slug: string, path: string) {
  const artists = await listVisibleArtists(db, actor);
  const subject = pathSubject(path, slug);
  let artistId: string | null = null;
  let siteId: string | null = null;
  if (subject?.kind === "artist") artistId = subject.id;
  if (subject?.kind === "site" && isUuid(subject.id)) {
    const [site] = await db.select({ artistId: sites.artistId }).from(sites).where(eq(sites.id, subject.id));
    if (site) [artistId, siteId] = [site.artistId, subject.id];
  }
  if (subject?.kind === "page" && isUuid(subject.id)) {
    const [page] = await db.select({ artistId: sites.artistId, siteId: sites.id }).from(pages).innerJoin(sites, eq(pages.siteId, sites.id)).where(eq(pages.id, subject.id));
    if (page) [artistId, siteId] = [page.artistId, page.siteId];
  }
  const chosen = artists.find((a) => a.id === artistId) ?? (artists.length === 1 ? artists[0] : null);
  let artist: NavArtist | null = null;
  if (chosen) {
    const artistSites = await db.select({ id: sites.id, name: sites.name }).from(sites).where(eq(sites.artistId, chosen.id)).orderBy(asc(sites.name));
    artist = { ...chosen, sites: artistSites, siteId: chosen.id === artistId ? siteId : null };
  }
  return {
    artists,
    artist,
    item: artist ? await itemCrumb(db, path, slug, artist) : null,
    /** Whether the screen is about the Artist (it is in the path), rather than the Artist being the Staff member's only one. */
    artistInPath: artist !== null && artist.id === artistId,
    approves: actor.isOwner || artists.some((a) => roleAllows(a.access, "approve-content")),
    /** Whether they may start a New Site wizard (CONTEXT.md): owners, and Designers of some Artist. */
    makesSites: actor.isOwner || artists.some((a) => roleAllows(a.access, "edit-design")),
  };
}

/** The breadcrumb's last step on a Page or Content item screen: its kind and name, such as "Gig: Ulster Hall" (from its Draft when it has one), if this Staff member may open it. */
async function itemCrumb(db: Db, path: string, slug: string, artist: NavArtist): Promise<{ label: string; href: string } | null> {
  const item = pathItem(path, slug);
  if (!item) return null;
  if (item.kind === "page") {
    if (!roleAllows(artist.access, "edit-design")) return null;
    const [page] = await db.select({ title: pages.title, draft: pages.draft }).from(pages).innerJoin(sites, eq(pages.siteId, sites.id)).where(and(eq(pages.id, item.id), eq(sites.artistId, artist.id)));
    return page ? { label: `Page: ${adminTitle(page)}`, href: item.href } : null;
  }
  if (!roleAllows(artist.access, "edit-content")) return null;
  if (item.kind === "gig") {
    const [gig] = await db.select({ venue: gigs.venue, city: gigs.city, draft: gigs.draft }).from(gigs).where(and(eq(gigs.id, item.id), eq(gigs.artistId, artist.id)));
    return gig ? { label: `${CONTENT_TYPES.gig.item}: ${gigName(gig.draft ?? gig)}`, href: item.href } : null;
  }
  const table = TITLED_CONTENT[item.kind as Exclude<ContentType, "gig">];
  const [row] = await db.select({ title: table.title, draft: table.draft }).from(table).where(and(eq(table.id, item.id), eq(table.artistId, artist.id)));
  return row ? { label: `${CONTENT_TYPES[item.kind].item}: ${adminTitle(row)}`, href: item.href } : null;
}
