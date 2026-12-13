import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace, givenPublishable } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import type { ComponentContext } from "../components/definition";
import { loadPageData } from "../components/page-data";
import { PageView } from "../components/page-view";
import { saveArtistProfile } from "../content/artist-profile";
import {
  addComponent,
  createDetailLayout,
  createPage,
  createPreviewLink,
  editablePage,
  openSiteFrame,
  publishPage,
  updateComponent,
  updatePageSettings,
} from "../page-builder/page-builder";
import { CookieSettingsLink } from "../components/consent-banner";
import { createNewsPost, publishNewsPost } from "../content/news";
import { resolveSitePath } from "./resolve-path";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-10T12:00:00Z");

async function givenSite() {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = { ...(await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" })), artistId: artist.id };
  const home = await createPage(db, owner, site.id, { title: "Tour", slug: "tour" });
  await addComponent(db, owner, home.id, "rich-text");
  const text = (await editablePage(db, owner, home.id)).draft.components[0];
  await updateComponent(db, owner, home.id, text.id, settings({ blocks: "Tour dates" }));
  await publishPage(db, owner, home.id);
  return { owner, artist, site, page: home };
}

function settings(values: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return form;
}

async function visit(site: { id: string; artistId: string }, address: string) {
  const resolved = await resolveSitePath(db, site, address.split("/").filter(Boolean), now);
  if ("refused" in resolved || "redirect" in resolved) throw new Error(`No page at ${address}`);
  const { basePath, pageNumber, detail, detailPatterns } = resolved;
  const context: ComponentContext = { db, artistId: site.artistId, siteId: site.id, now, query: new URLSearchParams(), basePath, pageNumber, detail, detailPatterns };
  return renderToStaticMarkup(<PageView page={resolved.page} data={await loadPageData(resolved.page, context)} />);
}

describe("the Site frame on Sites", () => {
  it("shows no chrome until the frame is published, then shows it around every Page", async () => {
    const { owner, artist, site } = await givenSite();
    await saveArtistProfile(db, owner, artist.id, {
      shortBio: "",
      longBio: "",
      genre: "",
      logo: "",
      heroImages: [],
      socialLinks: "https://www.instagram.com/theundertones",
      supporterLinks: "Patreon | https://www.patreon.com/undertones",
      pressPhotos: [],
      techRider: "",
      bookingName: "",
      bookingEmail: "",
      bookingPhone: "",
    });
    const frame = await openSiteFrame(db, owner, site.id);
    const [header, , footer] = (await editablePage(db, owner, frame.id)).draft.components;
    await updateComponent(
      db,
      owner,
      frame.id,
      header.id,
      settings({ navigation: "Home | /\nTour | /tour", shopLabel: "Shop", shopLink: "https://shop.example.com", showLogo: "on", showName: "on" }),
    );
    await updateComponent(db, owner, frame.id, footer.id, settings({ links: "", text: "© {year} {name}", showSocial: "on" }));
    const bar = await addComponent(db, owner, frame.id, "announcement-bar");
    await updateComponent(db, owner, frame.id, bar, settings({ message: "New single out now", linkLabel: "Listen", link: "/releases" }));

    expect(await visit(site, "/tour")).toBe('<a class="bc-skip-link" href="#main">Skip to content</a><main id="main" class="c-page-content" tabindex="-1"><div class="c-rich-text"><p>Tour dates</p></div></main>');

    await publishPage(db, owner, frame.id);
    const html = await visit(site, "/tour");
    expect(html).toMatch(/c-header[\s\S]*<main id="main" class="c-page-content"[^>]*><div class="c-rich-text"><p>Tour dates<\/p><\/div><\/main>[\s\S]*c-footer/);
    expect(html).toContain('<a href="/tour" class="c-header__link" aria-current="page">Tour</a>');
    expect(html).toContain('href="https://shop.example.com/" class="c-header__link">Shop</a>');
    expect(html).toContain('<p class="c-footer__text">© 2026 The Undertones</p>');
    expect(html).toContain('<span class="bc-visually-hidden">Patreon</span>');
    expect(html).toContain("New single out now");
  });

  it("frames Detail layouts, and previews a Page's Draft inside the live frame", async () => {
    const { owner, artist, site, page } = await givenSite();
    const frame = await openSiteFrame(db, owner, site.id);
    await publishPage(db, owner, frame.id);
    const layout = await createDetailLayout(db, owner, site.id, "news");
    await publishPage(db, owner, layout.id);
    const post = await createNewsPost(db, owner, artist.id, { title: "Back on the road" });
    await givenPublishable(db, "news", artist.id, post.id);
    await publishNewsPost(db, owner, artist.id, post.id, { now: new Date("2026-12-01T12:00:00Z") });

    expect(await visit(site, `/news/back-on-the-road`)).toMatch(/c-header[\s\S]*<main[^>]*>[\s\S]*Back on the road[\s\S]*<\/main>[\s\S]*c-footer/);

    await addComponent(db, owner, page.id, "divider");
    const token = await createPreviewLink(db, owner, page.id, { now });
    const preview = await visit(site, `/_preview/${token}`);
    expect(preview).toMatch(/c-header[\s\S]*<main[^>]*>[\s\S]*Tour dates[\s\S]*c-divider[\s\S]*<\/main>[\s\S]*c-footer/);
  });

  it("previews the frame's Draft around the live home Page", async () => {
    const { owner, site } = await givenSite();
    const frame = await openSiteFrame(db, owner, site.id);
    const bar = await addComponent(db, owner, frame.id, "announcement-bar");
    await updateComponent(db, owner, frame.id, bar, settings({ message: "Coming soon", linkLabel: "", link: "" }));
    const token = await createPreviewLink(db, owner, frame.id, { now });
    const preview = await visit(site, `/_preview/${token}`);
    expect(preview).toContain("Coming soon");
    expect(preview).toContain('<main id="main" class="c-page-content" tabindex="-1"></main>');
  });

  it("shows a Page set to go without the frame on its own, with links to the Legal pages after it", async () => {
    const { owner, site, page } = await givenSite();
    const frame = await openSiteFrame(db, owner, site.id);
    await publishPage(db, owner, frame.id);
    await updatePageSettings(db, owner, page.id, { title: "Tour", slug: "tour", seoTitle: "", seoDescription: "", hideFrame: true });
    // Only once it is published.
    expect(await visit(site, "/tour")).toContain("c-header");
    const token = await createPreviewLink(db, owner, page.id, { now });
    expect(await visit(site, `/_preview/${token}`)).not.toContain("c-header");

    await publishPage(db, owner, page.id);
    expect(await visit(site, "/tour")).toBe('<a class="bc-skip-link" href="#main">Skip to content</a><main id="main" class="c-page-content" tabindex="-1"><div class="c-rich-text"><p>Tour dates</p></div></main>');
    const legal = renderToStaticMarkup(<CookieSettingsLink withLegalLinks />);
    for (const address of ["/privacy", "/accessibility", "/cookies"]) expect(legal).toContain(`href="${address}"`);

    // A preview of the frame still shows it, around the frameless home Page too.
    const frameToken = await createPreviewLink(db, owner, frame.id, { now });
    expect(await visit(site, `/_preview/${frameToken}`)).toContain("c-header");
  });
});
