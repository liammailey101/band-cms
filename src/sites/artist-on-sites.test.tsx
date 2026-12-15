import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import type { ComponentContext } from "../components/definition";
import { loadPageData } from "../components/page-data";
import { PageView } from "../components/page-view";
import { saveArtistProfile, type ArtistProfileInput } from "../content/artist-profile";
import { addLineupMember } from "../content/lineup";
import { lineupMembers } from "../db/schema";
import { addPressQuote } from "../content/press";
import { updateMedia, uploadMedia } from "../media/media";
import { diskStorage } from "../media/storage";
import { addComponent, createPage, editablePage, publishPage, updateComponent } from "../page-builder/page-builder";
import { resolveSitePath } from "./resolve-path";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-10T12:00:00Z");

async function givenArtistSite() {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = { ...(await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" })), artistId: artist.id };
  const storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-epk-")));
  const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#335577" } }).png().toBuffer();
  const image = async (altText: string) => {
    const item = await uploadMedia(db, owner, artist.id, new File([new Uint8Array(png)], "p.png", { type: "image/png" }), { storage });
    await updateMedia(db, owner, artist.id, item.id, { title: altText, altText, decorative: false, tags: { names: ["band"], createSimilar: true } });
    return item;
  };
  const rider = await uploadMedia(db, owner, artist.id, new File([new TextEncoder().encode("%PDF-1.7 rider")], "rider.pdf", { type: "application/pdf" }), { storage });
  return { owner, artist, site, image, rider };
}
const EMPTY_PROFILE: ArtistProfileInput = {
  shortBio: "",
  longBio: "",
  genre: "",
  logo: "",
  heroImages: [],
  socialLinks: "",
  supporterLinks: "",
  pressPhotos: [],
  techRider: "",
  bookingName: "",
  bookingEmail: "",
  bookingPhone: "",
};
type Owner = Awaited<ReturnType<typeof givenArtistSite>>["owner"];

/** A published Page holding these Components, each with its settings. */
async function givenPage(owner: Owner, siteId: string, slug: string, components: [string, Record<string, string>][]) {
  const page = await createPage(db, owner, siteId, { title: slug, slug });
  for (const [type, settings] of components) {
    await addComponent(db, owner, page.id, type);
    const placed = (await editablePage(db, owner, page.id)).draft.components.at(-1)!;
    const form = new FormData();
    for (const [name, value] of Object.entries(settings)) form.set(name, value);
    await updateComponent(db, owner, page.id, placed.id, form);
  }
  await publishPage(db, owner, page.id);
}

async function visit(site: { id: string; artistId: string }, address: string) {
  const resolved = await resolveSitePath(db, site, address.split("/").filter(Boolean), now);
  if ("refused" in resolved || "redirect" in resolved) throw new Error(`No page at ${address}`);
  const { basePath, pageNumber, detail, detailPatterns } = resolved;
  const context: ComponentContext = { db, artistId: site.artistId, siteId: site.id, now, query: new URLSearchParams(), basePath, pageNumber, detail, detailPatterns };
  return renderToStaticMarkup(<PageView page={resolved.page} data={await loadPageData(resolved.page, context)} />);
}

describe("the Artist on Sites", () => {
  it("builds an EPK page from the bio, Line-up, press quotes, press photos, tech rider and booking contact", async () => {
    const { owner, artist, site, image, rider } = await givenArtistSite();
    const [hero, logo, press, feargalPhoto] = [await image("The band live"), await image("The Undertones logo"), await image("Press shot"), await image("Feargal")];
    await saveArtistProfile(db, owner, artist.id, {
      shortBio: "Derry punk legends.",
      longBio: "# Story\n\nFormed in 1975.",
      genre: "Punk",
      logo: logo.id,
      heroImages: [hero.id],
      socialLinks: "https://www.instagram.com/theundertones",
      supporterLinks: "Merch | https://shop.example.com",
      pressPhotos: [press.id],
      techRider: rider.id,
      bookingName: "Midnight Mango",
      bookingEmail: "bookings@example.com",
      bookingPhone: "+44 (0)28 7126 0000",
    });
    await addLineupMember(db, owner, artist.id, { name: "Feargal Sharkey", role: "Vocals", photo: feargalPhoto.id, bio: "Sang.", current: false });
    // Moved across from an old site without a photo: Sites still show it.
    await db.insert(lineupMembers).values({ artistId: artist.id, name: "Paul McLoone", role: "Vocals", photo: null, bio: "", current: true, position: 1 });
    await addPressQuote(db, owner, artist.id, { outlet: "NME", quote: "Perfect pop.", link: "https://nme.example/a", date: "1979-05-01" });

    await givenPage(owner, site.id, "epk", [
      ["artist-hero", { showName: "on", showShortBio: "on" }],
      ["artist-bio", { heading: "About", length: "both", showLogo: "on", showGenre: "on" }],
      ["lineup-grid", { heading: "", which: "all", showPhotos: "on", showBios: "on" }],
      ["press-quotes", { heading: "Press", limit: "5", showDates: "on" }],
      ["artist-links", { heading: "", which: "both" }],
      ["press-photos", { heading: "Press photos" }],
      ["tech-rider", { label: "" }],
      ["booking-contact", { heading: "Booking" }],
    ]);
    const html = await visit(site, "/epk");
    expect(html).toContain("<h1>The Undertones</h1>");
    expect(html).toContain('alt="The band live"');
    // The hero heads the Page, so it is fetched first (#151).
    expect(/<img class="c-artist-hero__image"[^>]*>/.exec(html)![0]).toMatch(/fetchpriority="high"/i);
    expect(html).toContain('<p class="c-artist-bio__short">Derry punk legends.</p>');
    // The long bio's heading sits below the Component's own.
    expect(html).toContain("<h3>Story</h3>");
    expect(html).toContain('alt="The Undertones logo"');
    expect(html).toMatch(/Feargal Sharkey[\s\S]*Paul McLoone/);
    expect(html).toContain('<h2 class="c-lineup-grid__name">Feargal Sharkey</h2><p class="c-lineup-grid__role">Vocals<span class="c-lineup-grid__former"> (former)</span></p>');
    expect(html).toContain('<blockquote cite="https://nme.example/a"><p>Perfect pop.</p></blockquote>');
    expect(html).toContain('<a href="https://nme.example/a">NME</a>, <time dateTime="1979-05-01">');
    expect(html).toContain('<nav class="c-artist-links c-artist-links--both" aria-label="Links">');
    expect(html).toContain('>Instagram</a>');
    expect(html).toContain('>Merch</a>');
    expect(html).toMatch(new RegExp(`<a href="/_media/${press.id}/w\\d+\\.webp" download="" class="c-press-photos__download">Download photo 1`));
    expect(html).toContain(`<a href="/_media/${rider.id}/original" class="bc-button">Download the tech rider<span class="c-tech-rider__about"> (PDF, 1 KB)</span></a>`);
    expect(html).toContain('<a href="mailto:bookings@example.com">bookings@example.com</a>');
    expect(html).toContain('<a href="tel:+4402871260000">+44 (0)28 7126 0000</a>');
  });

  it("builds a press kit: files to download, and press photos that download when clicked, with captions and credits", async () => {
    const { owner, artist, site, image, rider } = await givenArtistSite();
    const press = await image("The band on a wall");
    await updateMedia(db, owner, artist.id, press.id, { title: "Band", altText: "The band on a wall", decorative: false, caption: "The Undertones, 2024", credit: "Sam Lee" });
    await saveArtistProfile(db, owner, artist.id, { ...EMPTY_PROFILE, pressPhotos: [press.id] });
    await givenPage(owner, site.id, "press-kit", [
      ["downloads", { heading: "Downloads", file1: rider.id, label1: "Download press one-sheet (PDF)", file2: "", label2: "Download logo pack" }],
      ["press-photos", { heading: "Press photos", intro: "Full-size images — click a photo to download it.", layout: "photo", showCaptions: "on", ratio: "4:3", emptyText: "" }],
    ]);
    const html = await visit(site, "/press-kit");
    // Only the files that are set; a label alone shows nothing.
    expect(html).toContain(`<section class="c-downloads" aria-labelledby=`);
    expect(html).toContain(`<li class="c-downloads__item"><a href="/_media/${rider.id}/original" download="" class="bc-button c-downloads__link">Download press one-sheet (PDF)<span class="c-downloads__about"> (PDF, 1 KB)</span></a></li>`);
    expect(html).not.toContain("Download logo pack");
    expect(html).toContain('<p class="c-press-photos__intro">Full-size images — click a photo to download it.</p>');
    // The photo is the link, named by what it shows.
    expect(html).toMatch(new RegExp(`<a href="/_media/${press.id}/w\\d+\\.webp" download="" class="c-press-photos__photo-link"><img[^>]*alt="The band on a wall"[^>]*/><span class="bc-visually-hidden"> \\(download, WebP, \\d+ × \\d+ pixels\\)</span></a>`));
    expect(html).toContain('<figcaption class="c-press-photos__caption">The Undertones, 2024 <span class="c-press-photos__credit">Photo: Sam Lee</span></figcaption>');
    expect(html).not.toContain("c-press-photos__download");
    expect(html).toContain('<section class="c-press-photos c-press-photos--crop">');
  });

  it("says so when there are no press photos, if asked, and shows no downloads box with no files", async () => {
    const { owner, site } = await givenArtistSite();
    await givenPage(owner, site.id, "press", [
      ["downloads", { heading: "Downloads", file1: "", label1: "Logo pack" }],
      ["press-photos", { heading: "Press photos", emptyText: "Press material coming soon." }],
    ]);
    const html = await visit(site, "/press");
    expect(html).not.toContain("c-downloads");
    expect(html).toContain('<p class="c-press-photos__empty">Press material coming soon.</p>');
  });

  it("shows current or past members only when asked, and nothing for an empty profile", async () => {
    const { owner, artist, site } = await givenArtistSite();
    await db.insert(lineupMembers).values([
      { artistId: artist.id, name: "Feargal Sharkey", role: "", photo: null, bio: "", current: false, position: 0 },
      { artistId: artist.id, name: "Paul McLoone", role: "", photo: null, bio: "", current: true, position: 1 },
    ]);
    await givenPage(owner, site.id, "band", [
      ["lineup-grid", { heading: "Now", which: "current", showPhotos: "on", showBios: "" }],
      ["lineup-grid", { heading: "Then", which: "past", showPhotos: "", showBios: "" }],
      ["artist-bio", { heading: "", length: "long", showLogo: "", showGenre: "" }],
      ["booking-contact", { heading: "Booking" }],
      ["tech-rider", { label: "" }],
    ]);
    const html = await visit(site, "/band");
    expect(html).toMatch(/Now<\/h2>[\s\S]*Paul McLoone[\s\S]*Then<\/h2>[\s\S]*Feargal Sharkey/);
    expect(html).not.toContain("c-artist-bio");
    expect(html).not.toContain("c-booking-contact");
    expect(html).not.toContain("c-tech-rider");
  });
});
