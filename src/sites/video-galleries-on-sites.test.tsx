import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { renderToStaticMarkup } from "react-dom/server";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace, givenPublishable } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import type { ComponentContext } from "../components/definition";
import { loadPageData } from "../components/page-data";
import { PageView } from "../components/page-view";
import { pageNumberOutOfRange } from "../components/paging";
import { setGalleryOrder } from "../content/gallery-order";
import { createVideoGallery, publishVideoGallery, saveVideoGalleryDraft, type VideoGalleryDraftInput } from "../content/video-galleries";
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
  const storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-video-site-")));
  const upload = (name: string, bytes: Uint8Array<ArrayBuffer>, type: string) => uploadMedia(db, owner, artist.id, new File([bytes], name, { type }), { storage, tags: { names: ["live"], createSimilar: true } });
  return { owner, artist, site, upload };
}
type Owner = Awaited<ReturnType<typeof givenArtistSite>>["owner"];

async function publishGalleryWith(owner: Owner, artistId: string, input: Partial<VideoGalleryDraftInput> & { title: string; date: string }) {
  const gallery = await createVideoGallery(db, owner, artistId, { title: input.title, date: input.date });
  await saveVideoGalleryDraft(db, owner, artistId, gallery.id, { slug: "", description: "", cover: "", videos: [], addLinks: "", addUploads: [], ...input });
  await givenPublishable(db, "video-gallery", artistId, gallery.id);
  await publishVideoGallery(db, owner, artistId, gallery.id);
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

async function visit(site: { id: string; artistId: string }, address: string, consent: ComponentContext["consent"] = "all") {
  const resolved = await resolveSitePath(db, site, address.split("/").filter(Boolean), now);
  if ("refused" in resolved || "redirect" in resolved) return { status: 404 as const, html: "" };
  const { basePath, pageNumber, detail, detailPatterns } = resolved;
  const context: ComponentContext = { db, artistId: site.artistId, siteId: site.id, now, query: new URLSearchParams(), basePath, pageNumber, detail, detailPatterns, consent };
  const data = await loadPageData(resolved.page, context);
  if (pageNumberOutOfRange(pageNumber, data)) return { status: 404 as const, html: "" };
  return { status: 200 as const, html: renderToStaticMarkup(<PageView page={resolved.page} data={data} />) };
}

describe("video galleries on Sites", () => {
  it("play YouTube and Vimeo videos in privacy-friendly players, and uploads with their captions", async () => {
    const { owner, artist, site, upload } = await givenArtistSite();
    const mp4 = await upload("encore.mp4", new Uint8Array(Buffer.from("\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00", "latin1")), "video/mp4");
    const vtt = await upload("encore.vtt", new TextEncoder().encode("WEBVTT\n"), "text/vtt");
    const gallery = await publishGalleryWith(owner, artist.id, {
      title: "Ulster Hall",
      date: "1979-12-10",
      videos: [
        { source: "youtube", ref: "dQw4w9WgXcQ", title: "Teenage Kicks", description: "Opening song.", date: "1979-12-10", captions: "" },
        { source: "vimeo", ref: "76979871/ab12cd34ef", title: "", description: "", captions: "" },
        { source: "upload", ref: mp4.id, title: "Encore", description: "", captions: vtt.id },
      ],
    });
    await givenPageWith(owner, site.id, "videos", "video-gallery", { gallery: gallery.id, heading: "", layout: "list", showDescriptions: "on", showDates: "on" });
    await givenPageWith(owner, site.id, "grid", "video-gallery", { gallery: gallery.id, heading: "Live", layout: "grid", showDescriptions: "" });

    const { html } = await visit(site, "/videos");
    expect(html).toContain('<section class="c-video-gallery c-video-gallery--list" aria-label="Ulster Hall: videos">');
    expect(html).toContain('src="https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0" title="Teenage Kicks (YouTube video)"');
    expect(html).toContain('src="https://player.vimeo.com/video/76979871?dnt=1&amp;h=ab12cd34ef" title="Ulster Hall: video 2 (Vimeo video)" loading="lazy"');
    expect(html).toContain('<h2 class="c-video-gallery__title">Teenage Kicks</h2>');
    expect(html).toContain("Opening song.");
    // A video's date sits under its title, as the old Undertones site showed it; videos without one show none.
    expect(html).toContain('<h2 class="c-video-gallery__title">Teenage Kicks</h2><p class="c-video-gallery__date"><time dateTime="1979-12-10">10 December 1979</time></p><p class="c-video-gallery__description">');
    expect(html.match(/c-video-gallery__date/g)).toHaveLength(1);
    expect(html).toContain('<a href="https://www.youtube.com/watch?v=dQw4w9WgXcQ">Watch on YouTube<span class="bc-visually-hidden">: Teenage Kicks</span></a>');
    expect(html).toContain(`<video class="c-video-gallery__player" controls="" preload="metadata" src="/_media/${mp4.id}/original" aria-label="Encore">`);
    expect(html).toContain(`<track kind="captions" src="/_media/${vtt.id}/original" srcLang="en" label="English" default=""/>`);

    // Before the visitor allows cookies: no YouTube or Vimeo player, but uploads (no third party) still play.
    const unchosen = (await visit(site, "/videos", null)).html;
    expect(unchosen).not.toContain("youtube-nocookie.com/embed");
    expect(unchosen).not.toContain("player.vimeo.com");
    expect(unchosen).toContain("This YouTube player sets cookies");
    expect(unchosen).toContain('<div class="c-video-gallery__consent">');
    expect(unchosen).toContain(`src="/_media/${mp4.id}/original"`);

    const grid = (await visit(site, "/grid")).html;
    expect(grid).toContain("c-video-gallery--grid");
    expect(grid).toContain('<h3 class="c-video-gallery__title">Teenage Kicks</h3>');
    expect(grid).not.toContain("Opening song.");
    expect(grid).not.toContain("c-video-gallery__date");
  });

  it("list galleries with covers, dates and descriptions, paged, linking through the Video gallery layout", async () => {
    const { owner, artist, site, upload } = await givenArtistSite();
    const png = await sharp({ create: { width: 32, height: 18, channels: 3, background: "#224488" } }).png().toBuffer();
    const cover = await upload("cover.png", new Uint8Array(png), "image/png");
    await updateMedia(db, owner, artist.id, cover.id, { title: "cover", altText: "The band", decorative: false });
    for (let i = 1; i <= 3; i++) {
      await publishGalleryWith(owner, artist.id, { title: `Videos ${i}`, date: `197${i}-01-01`, description: `About ${i}`, cover: cover.id, addLinks: "https://youtu.be/dQw4w9WgXcQ" });
    }
    const layout = await createDetailLayout(db, owner, site.id, "video-gallery");
    await publishPage(db, owner, layout.id);
    await givenPageWith(owner, site.id, "video-list", "video-gallery-list", { heading: "Videos", pageSize: "2", showDescriptions: "on", showDates: "on" });

    const first = (await visit(site, "/video-list")).html;
    expect(first).toMatch(/Videos 3[\s\S]*Videos 2/);
    expect(first).not.toContain("Videos 1<");
    expect(first).toContain('<time dateTime="1973-01-01">');
    expect(first).toContain(", 1 video</p>");
    expect(first).toContain('<p class="c-video-gallery-list__description">About 3</p>');
    expect(first).toContain(`/_media/${cover.id}/`);
    expect(first).toContain('href="/videos/videos-3"');
    expect((await visit(site, "/video-list/page/2")).html).toContain("Videos 1");
    expect((await visit(site, "/video-list/page/3")).status).toBe(404);

    const shown = await visit(site, "/videos/videos-1");
    expect(shown.status).toBe(200);
    expect(shown.html).toContain("<h1>Videos 1</h1>");
    expect(shown.html).toContain('<p class="c-video-gallery-header__description">About 1</p>');
    expect(shown.html).toContain("youtube-nocookie.com/embed/dQw4w9WgXcQ");
  });

  it("list galleries in their hand-set order when set to", async () => {
    const { owner, artist, site } = await givenArtistSite();
    const older = await publishGalleryWith(owner, artist.id, { title: "Promos", date: "1978-01-01" });
    const newer = await publishGalleryWith(owner, artist.id, { title: "Live", date: "1980-01-01" });
    await setGalleryOrder(db, owner, artist.id, "video-gallery", [older.id, newer.id]);
    await givenPageWith(owner, site.id, "hand-set", "video-gallery-list", { heading: "Videos", pageSize: "12", order: "hand-set" });
    await givenPageWith(owner, site.id, "newest", "video-gallery-list", { heading: "Videos", pageSize: "12", order: "newest" });

    expect((await visit(site, "/hand-set")).html).toMatch(/Promos[\s\S]*Live/);
    expect((await visit(site, "/newest")).html).toMatch(/Live[\s\S]*Promos/);
  });

  it("show picked videos from any gallery as posters, else the newest, loading nothing from YouTube or Vimeo", async () => {
    const { owner, artist, site } = await givenArtistSite();
    await publishGalleryWith(owner, artist.id, {
      title: "Promos",
      date: "1978-09-01",
      videos: [
        { source: "youtube", ref: "aaaaaaaaaaa", title: "Teenage Kicks", description: "The first single.", date: "1978-09-22", captions: "" },
        { source: "youtube", ref: "bbbbbbbbbbb", title: "Jimmy Jimmy", description: "", captions: "" },
      ],
    });
    await publishGalleryWith(owner, artist.id, {
      title: "Live",
      date: "1983-01-01",
      videos: [{ source: "vimeo", ref: "76979871", title: "Live in Derry", description: "", captions: "" }],
    });
    const settings = { heading: "Videos", count: "3", showDates: "on", showDescriptions: "on", moreLink: "/videos", moreLabel: "All videos" };
    await givenPageWith(owner, site.id, "newest", "video-picks", { ...settings, picks: "" });
    await givenPageWith(owner, site.id, "picked", "video-picks", { ...settings, picks: "https://youtu.be/bbbbbbbbbbb\nhttps://vimeo.com/76979871" });

    const newest = (await visit(site, "/newest")).html;
    expect(newest).toMatch(/Live in Derry[\s\S]*Teenage Kicks[\s\S]*Jimmy Jimmy/);
    expect(newest).toContain('<a class="c-video-picks__more" href="/videos">All videos<span aria-hidden="true"> →</span></a>');
    expect(newest).toContain(
      '<a class="c-video-picks__poster" href="https://www.youtube.com/watch?v=aaaaaaaaaaa" data-video="1"><img class="c-video-picks__image" src="/_video-thumbnail/aaaaaaaaaaa" alt=""',
    );
    expect(newest).toContain('<span class="bc-visually-hidden">Play Teenage Kicks (YouTube video)</span>');
    expect(newest).toContain('<h3 class="c-video-picks__title">Teenage Kicks</h3><p class="c-video-picks__date"><time dateTime="1978-09-22">22 September 1978</time></p><p class="c-video-picks__description">The first single.</p>');
    // A Vimeo video has no poster still: its poster is a plain box with the play mark.
    expect(newest).toContain('<a class="c-video-picks__poster" href="https://vimeo.com/76979871" data-video="0"><span class="c-video-picks__play"');
    // Nothing loads from YouTube or Vimeo until the visitor plays a video.
    expect(newest).not.toContain("youtube-nocookie.com");
    expect(newest).not.toContain("<iframe");

    const picked = (await visit(site, "/picked")).html;
    expect(picked).toMatch(/Jimmy Jimmy[\s\S]*Live in Derry/);
    expect(picked).not.toContain("Teenage Kicks");
  });
});
