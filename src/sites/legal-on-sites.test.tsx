import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace, givenPublishable } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { eq } from "drizzle-orm";
import { artistRoles, sites } from "../db/schema";
import type { ComponentContext } from "../components/definition";
import { loadPageData } from "../components/page-data";
import { PageView } from "../components/page-view";
import { addComponent, createDetailLayout, createPage, editablePage, publishPage, updateComponent } from "../page-builder/page-builder";
import { createRelease, publishRelease } from "../content/releases";
import { resolveSitePath } from "./resolve-path";
import { legalForDesign, saveLegal } from "./site-legal";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-10T12:00:00Z");

async function givenArtistSite() {
  const workspace = await givenWorkspace(db, { name: "Midnight Mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = { ...(await createSite(db, workspace.id, artist.id, { name: "The Undertones", subdomain: "undertones" })), artistId: artist.id };
  return { workspace, owner, artist, site };
}
type Owner = Awaited<ReturnType<typeof givenArtistSite>>["owner"];

async function givenPageWith(owner: Owner, siteId: string, slug: string, type: string, settings: Record<string, string> = {}) {
  const page = await createPage(db, owner, siteId, { title: slug, slug });
  await addComponent(db, owner, page.id, type);
  if (Object.keys(settings).length > 0) {
    const [placed] = (await editablePage(db, owner, page.id)).draft.components;
    const form = new FormData();
    for (const [name, value] of Object.entries(settings)) form.set(name, value);
    await updateComponent(db, owner, page.id, placed.id, form);
  }
  await publishPage(db, owner, page.id);
}

async function visit(site: { id: string; artistId: string }, address: string, consent: ComponentContext["consent"] = null) {
  const resolved = await resolveSitePath(db, site, address.split("/").filter(Boolean), now);
  if ("refused" in resolved || "redirect" in resolved) return null;
  const { basePath, pageNumber, detail, detailPatterns } = resolved;
  const context: ComponentContext = { db, artistId: site.artistId, siteId: site.id, now, query: new URLSearchParams(), basePath, pageNumber, detail, detailPatterns, consent };
  const data = await loadPageData(resolved.page, context);
  return { title: resolved.page.title, html: renderToStaticMarkup(<PageView page={resolved.page} data={data} />) };
}

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

describe("privacy, cookie and accessibility pages", () => {
  it("are generated on every Site, naming the Workspace until the Site's legal settings are saved", async () => {
    const { site } = await givenArtistSite();
    const privacy = await visit(site, "/privacy");
    expect(privacy?.title).toBe("Privacy notice");
    expect(privacy?.html).toContain("<h1>Privacy notice</h1>");
    expect(privacy?.html).toContain("Midnight Mango runs The Undertones and is responsible for the personal data it collects");
    expect(privacy?.html).toContain("ico.org.uk");
    expect(privacy?.html).not.toContain("fan club");

    expect((await visit(site, "/cookies"))?.html).toContain("bc_consent: remembers your cookie choice, for 6 months.");
    const accessibility = await visit(site, "/accessibility");
    expect(accessibility?.html).toContain("WCAG) 2.2 at level AA");
    expect(accessibility?.html).toContain("equalityadvisoryservice.com");
    expect(await visit(site, "/terms")).toBeNull();
  });

  it("follow the Site's settings and the services its live Pages use, as they change", async () => {
    const { owner, site } = await givenArtistSite();
    await saveLegal(db, owner, site.id, form({ ownerName: "Mango Music Ltd", contactEmail: "hello@mango.test", postalAddress: "1 Derry Road\nBelfast", otherServices: "Mailchimp: sends the newsletter" }));
    await givenPageWith(owner, site.id, "listen", "embed", { address: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", title: "", size: "compact" });
    await givenPageWith(owner, site.id, "join", "fan-club");

    const privacy = (await visit(site, "/privacy"))!.html;
    expect(privacy).toContain("Mango Music Ltd runs The Undertones");
    expect(privacy).toContain('<a href="mailto:hello@mango.test">hello@mango.test</a>');
    expect(privacy).toContain("1 Derry Road\nBelfast");
    expect(privacy).toContain("Spotify: Plays music on this Site. The player sets cookies. It loads only if you allow cookies.");
    expect(privacy).toContain("Mailchimp: sends the newsletter");
    expect(privacy).toContain("If you join the fan club");
    expect(privacy).toMatch(/Last updated \d{1,2} [A-Z][a-z]+ \d{4}\./);

    const cookies = (await visit(site, "/cookies", "essential"))!.html;
    expect(cookies).toContain("bc_fan: only if you join or sign in to the fan club");
    expect(privacy).toContain("based outside the UK");
    expect(cookies).toContain("<li>Spotify</li>");
    expect(cookies).toContain("You have chosen essential cookies only.");
    expect(cookies).toContain('name="returnPath" value="/cookies"');
  });

  it("name Spotify and Apple Music when a Release's players can open them", async () => {
    const { owner, artist, site } = await givenArtistSite();
    const release = await createRelease(db, owner, artist.id, {
      title: "The Undertones", slug: "", type: "album", releaseDate: "1979-05-13", label: "", artwork: "", tracks: [],
      streamingLinks: { spotify: "https://open.spotify.com/album/4uLU6hMCjMI75M1A2tKUQC", "apple-music": "https://music.apple.com/gb/album/x/1" },
      buyLinks: "", smartLink: "", preSaveLink: "", story: "", credits: "", personnel: "",
    });
    await givenPublishable(db, "release", artist.id, release.id);
    await publishRelease(db, owner, artist.id, release.id);
    const layout = await createDetailLayout(db, owner, site.id, "release");
    await addComponent(db, owner, layout.id, "release-links");
    const links = (await editablePage(db, owner, layout.id)).draft.components.find((c) => c.type === "release-links")!;
    await publishPage(db, owner, layout.id);
    // As links only, nothing loads from either service.
    expect((await visit(site, "/privacy"))!.html).not.toContain("Apple Music");

    await updateComponent(db, owner, layout.id, links.id, form({ heading: "", showServices: "on", showBuyLinks: "on", layout: "players", playersLabel: "Listen on" }));
    await publishPage(db, owner, layout.id);
    const privacy = (await visit(site, "/privacy"))!.html;
    expect(privacy).toContain("Spotify: Plays music on this Site. The player sets cookies. It loads only if you allow cookies.");
    expect(privacy).toContain("Apple Music (Apple): Plays music on this Site. The player sets cookies. It loads only if you allow cookies.");
  });

  it("say visits are counted without cookies on Plus Sites only (Site analytics)", async () => {
    const { site } = await givenArtistSite();
    expect((await visit(site, "/privacy"))?.html).not.toContain("We count visits to this Site ourselves");
    await db.update(sites).set({ plan: "plus" }).where(eq(sites.id, site.id));
    expect((await visit(site, "/privacy"))?.html).toContain("We count visits to this Site ourselves, without cookies");
    expect((await visit(site, "/cookies"))?.html).toContain("This Site counts visits without cookies");
  });

  it("give way to a Page of the Site's own at the same address", async () => {
    const { owner, site } = await givenArtistSite();
    await givenPageWith(owner, site.id, "privacy", "rich-text");
    expect((await visit(site, "/privacy"))?.html).not.toContain("<h1>Privacy notice</h1>");
  });
});

describe("the Site's legal settings", () => {
  it("are edited by the Site's Designers and owners, refusing a bad email address or overlong text", async () => {
    const { workspace, owner, artist, site } = await givenArtistSite();
    await expect(saveLegal(db, owner, site.id, form({ contactEmail: "not an email" }))).rejects.toMatchObject({ code: "email-invalid", field: "contactEmail" });
    await expect(saveLegal(db, owner, site.id, form({ ownerName: "x".repeat(201) }))).rejects.toMatchObject({ code: "legal-too-long", field: "ownerName" });

    const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
    await db.insert(artistRoles).values({ staffId: designer.id, artistId: artist.id, role: "designer" });
    await saveLegal(db, designer, site.id, form({ ownerName: "Mango Music Ltd" }));
    expect((await legalForDesign(db, designer, site.id)).settings.ownerName).toBe("Mango Music Ltd");

    const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
    await db.insert(artistRoles).values({ staffId: editor.id, artistId: artist.id, role: "editor" });
    await expect(saveLegal(db, editor, site.id, form({ ownerName: "Nope" }))).rejects.toMatchObject({ code: "not-permitted" });
  });
});
