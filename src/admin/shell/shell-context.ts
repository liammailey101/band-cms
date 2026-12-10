import { asc, eq } from "drizzle-orm";
import type { Db } from "../../db/client";
import { pages, sites } from "../../db/schema";
import { listVisibleArtists, roleAllows, type Actor } from "../permissions";
import { isUuid } from "../uuid";
import { pathSubject, type NavArtist } from "./admin-nav";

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
    /** Whether the screen is about the Artist (it is in the path), rather than the Artist being the Staff member's only one. */
    artistInPath: artist !== null && artist.id === artistId,
    approves: actor.isOwner || artists.some((a) => roleAllows(a.access, "approve-content")),
  };
}
