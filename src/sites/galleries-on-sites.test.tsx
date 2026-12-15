import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace, givenPublishable } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import type { ComponentContext } from "../components/definition";
import { loadPageData } from "../components/page-data";
import { PageView } from "../components/page-view";
import { pageNumberOutOfRange } from "../components/paging";
import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { setGalleryOrder } from "../content/gallery-order";
import { createPhotoGallery, publishPhotoGallery, savePhotoGalleryDraft } from "../content/photo-galleries";
import { updateMedia, uploadMedia } from "../media/media";
import { diskStorage } from "../media/storage";
import { addComponent, createDetailLayout, createPage, editablePage, publishPage, updateComponent } from "../page-builder/page-builder";
import { resolveSitePath } from "./resolve-path";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-10T12:00:00Z");

async function givenArtistSite() {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = { ...(await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" })), artistId: artist.id };
  return { owner, artist, site };
}
type Owner = Awaited<ReturnType<typeof givenArtistSite>>["owner"];

async function givenPhotos(owner: Owner, artistId: string, count: number) {
  const storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-gallery-site-")));
  const bytes = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#884422" } }).png().toBuffer();
  const ids: string[] = [];
  for (let i = 1; i <= count; i++) {
    const item = await uploadMedia(db, owner, artistId, new File([new Uint8Array(bytes)], `photo-${i}.png`, { type: "image/png" }), { storage, tags: { names: ["live"], createSimilar: true } });
    await updateMedia(db, owner, artistId, item.id, { title: `Photo ${i}`, altText: `Crowd shot ${i}`, decorative: false });
    ids.push(item.id);
  }
  return ids;
}

async function publishGalleryWith(owner: Owner, artistId: string, input: { title: string; date: string; photos: string[]; caption?: string; description?: string }) {
  const gallery = await createPhotoGallery(db, owner, artistId, { title: input.title, date: input.date });
  const photos = input.photos.map((media, i) => ({ media, caption: i === 0 ? (input.caption ?? "") : "", credit: i === 0 ? "Jane Doe" : "" }));
  await savePhotoGalleryDraft(db, owner, artistId, gallery.id, { title: input.title, slug: "", date: input.date, description: input.description ?? "", cover: "", photos, add: [] });
  await givenPublishable(db, "photo-gallery", artistId, gallery.id);
  await publishPhotoGallery(db, owner, artistId, gallery.id);
  return gallery;
}

async function givenPageWith(owner: Owner, siteId: string, slug: string, type: string, settings: Record<string, string>) {
  const page = await createPage(db, owner, siteId, { title: slug, slug });
  await addComponent(db, owner, page.id, type);
  const [placed] = (await editablePage(db, owner, page.id)).draft.components;
  const form = new FormData();
  for (const [name, value] of Object.entries(settings)) form.set(name, value);
  await updateComponent(db, owner, page.id, placed.id, form);
  await publishPage(db, owner, page.id);
}

async function visit(site: { id: string; artistId: string }, address: string) {
  const [path, search = ""] = address.split("?");
  const resolved = await resolveSitePath(db, site, path.split("/").filter(Boolean), now);
  if ("refused" in resolved || "redirect" in resolved) return { status: 404 as const, html: "" };
  const { basePath, pageNumber, detail, detailPatterns } = resolved;
  const context: ComponentContext = { db, artistId: site.artistId, siteId: site.id, now, query: new URLSearchParams(search), basePath, pageNumber, detail, detailPatterns };
  const data = await loadPageData(resolved.page, context);
  if (pageNumberOutOfRange(pageNumber, data)) return { status: 404 as const, html: "" };
  return { status: 200 as const, title: resolved.page.title, html: renderToStaticMarkup(<PageView page={resolved.page} data={data} />) };
}

describe("photo galleries on Sites", () => {
  it("show a chosen gallery as a grid, masonry or carousel, with captions, credits and a lightbox", async () => {
    const { owner, artist, site } = await givenArtistSite();
    const photos = await givenPhotos(owner, artist.id, 3);
    const gallery = await publishGalleryWith(owner, artist.id, { title: "Belfast, 1979", date: "1979-12-10", photos, caption: "On stage" });
    await givenPageWith(owner, site.id, "grid", "photo-gallery", { gallery: gallery.id, heading: "", layout: "grid", lightbox: "on", showCaptions: "on" });
    await givenPageWith(owner, site.id, "masonry", "photo-gallery", { gallery: gallery.id, heading: "", layout: "masonry", showCaptions: "on" });
    await givenPageWith(owner, site.id, "carousel", "photo-gallery", { gallery: gallery.id, heading: "Belfast", layout: "carousel" });

    const grid = (await visit(site, "/grid")).html;
    expect(grid).toContain("c-photo-gallery--grid");
    expect(grid).toContain('alt="Crowd shot 1"');
    expect(grid).toContain("<figcaption>On stage<span class=\"c-photo-gallery__credit\">Photo: Jane Doe</span></figcaption>");
    expect(grid).toMatch(new RegExp(`<a href="/_media/${photos[1]}/w\\d+\\.webp" data-photo="1" class="c-photo-gallery__open">`));
    expect(grid).toContain('<dialog class="c-photo-gallery__lightbox"');

    const masonry = (await visit(site, "/masonry")).html;
    expect(masonry).toContain("c-photo-gallery--masonry");
    expect(masonry).not.toContain("c-photo-gallery__lightbox");

    const carousel = (await visit(site, "/carousel")).html;
    expect(carousel).toContain('<div class="c-photo-gallery__scroller" tabindex="0" role="region" aria-roledescription="carousel" aria-label="Belfast, scroll sideways for more"><ul class="c-photo-gallery__items">');
    expect(carousel).not.toContain("<figcaption>");
  });

  it("list galleries with covers and photo counts, paged, linking through the Photo gallery layout", async () => {
    const { owner, artist, site } = await givenArtistSite();
    const [photo] = await givenPhotos(owner, artist.id, 1);
    for (let i = 1; i <= 3; i++) await publishGalleryWith(owner, artist.id, { title: `Gallery ${i}`, date: `197${i}-01-01`, photos: [photo] });
    const layout = await createDetailLayout(db, owner, site.id, "photo-gallery");
    await publishPage(db, owner, layout.id);
    await givenPageWith(owner, site.id, "photos", "photo-gallery-list", { heading: "Photos", pageSize: "2", showDates: "on" });

    const first = (await visit(site, "/photos")).html;
    expect(first).toMatch(/Gallery 3[\s\S]*Gallery 2/);
    expect(first).not.toContain("Gallery 1");
    expect(first).toContain(", 1 photo</p>");
    expect(first).toContain(`/_media/${photo}/`);
    expect(first).toContain('href="/photos/gallery-3"');
    expect((await visit(site, "/photos/page/2")).html).toContain("Gallery 1");
    expect((await visit(site, "/photos/page/3")).status).toBe(404);

    const shown = await visit(site, "/photos/gallery-1");
    expect(shown.status).toBe(200);
    expect(shown.html).toContain("<h1>Gallery 1</h1>");
    expect(shown.html).toContain('alt="Crowd shot 1"');
  });

  it("show a gallery's description under its title, and list galleries in their hand-set order when set to", async () => {
    const { owner, artist, site } = await givenArtistSite();
    const [photo] = await givenPhotos(owner, artist.id, 1);
    const first = await publishGalleryWith(owner, artist.id, { title: "Derry", date: "1977-01-01", photos: [photo], description: "Our first gig.\nThe Casbah." });
    const second = await publishGalleryWith(owner, artist.id, { title: "London", date: "1979-01-01", photos: [photo] });
    await setGalleryOrder(db, owner, artist.id, "photo-gallery", [first.id, second.id]);
    const layout = await createDetailLayout(db, owner, site.id, "photo-gallery");
    await publishPage(db, owner, layout.id);
    await givenPageWith(owner, site.id, "photos", "photo-gallery-list", { heading: "Photos", pageSize: "12", order: "hand-set" });
    await givenPageWith(owner, site.id, "newest", "photo-gallery-list", { heading: "Photos", pageSize: "12" });

    expect((await visit(site, "/photos")).html).toMatch(/Derry[\s\S]*London/);
    expect((await visit(site, "/newest")).html).toMatch(/London[\s\S]*Derry/);
    // Lists leave descriptions to the gallery's own page, as the old site did.
    expect((await visit(site, "/photos")).html).not.toContain("Our first gig.");
    expect((await visit(site, "/photos/derry")).html).toContain('<p class="c-photo-gallery-header__description">Our first gig.\nThe Casbah.</p>');
    expect((await visit(site, "/photos/london")).html).not.toContain("c-photo-gallery-header__description");
  });

  it("keep galleries of 150 photos quick: thumbnails past the first few load only when scrolled to, larger views only when opened", async () => {
    const { owner, artist, site } = await givenArtistSite();
    const [photo] = await givenPhotos(owner, artist.id, 1);
    const many = await givenPhotos(owner, artist.id, 149);
    const gallery = await publishGalleryWith(owner, artist.id, { title: "Big night", date: "1980-01-01", photos: [photo, ...many] });
    await givenPageWith(owner, site.id, "big", "photo-gallery", { gallery: gallery.id, heading: "", layout: "grid", lightbox: "on", showCaptions: "" });

    const started = Date.now();
    const { html } = await visit(site, "/big");
    expect(Date.now() - started).toBeLessThan(2000);
    const thumbnails = html.split('class="c-photo-gallery__open"').length - 1;
    expect(thumbnails).toBe(150);
    expect(html.match(/loading="lazy"/g)?.length).toBe(146);
    // The lightbox renders no photo until one is opened.
    expect(html.match(/<img /g)?.length).toBe(150);
  }, 120_000);
});
