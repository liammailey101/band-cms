import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { whatStopsOnStandard } from "../billing/plan";
import { addComponent, openSiteFrame, publishPage } from "../page-builder/page-builder";
import { createSite } from "../admin/artists";
import { media, releases, sites } from "../db/schema";
import { audioPlayerComponent, parsePickedTracks } from "./audio-player-component";
import type { ComponentContext } from "./definition";

const db = useTestDb({ beforeEach, afterAll });

async function given() {
  const workspace = await givenWorkspace(db);
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" });
  const [kicks, summer] = await db
    .insert(media)
    .values([
      { artistId: artist.id, kind: "audio", title: "Kicks", filename: "kicks.wav", contentType: "audio/wav", size: 1, webCopy: true },
      { artistId: artist.id, kind: "audio", title: "Summer", filename: "summer.mp3", contentType: "audio/mpeg", size: 1 },
    ])
    .returning();
  const live = new Date("2026-01-01T00:00:00Z");
  const [ep] = await db
    .insert(releases)
    .values([
      {
        artistId: artist.id,
        slug: "teenage-kicks",
        title: "Teenage Kicks EP",
        releaseDate: "1978-09-01",
        publishedAt: live,
        tracks: [
          { title: "Teenage Kicks", length: null, lyrics: "", audio: { media: kicks.id, part: "full" } },
          { title: "Smarter Than U", length: null, lyrics: "" },
        ],
      },
      { artistId: artist.id, slug: "summer", title: "Here Comes the Summer", releaseDate: "1979-07-01", publishedAt: live, tracks: [{ title: "Here Comes the Summer", length: null, lyrics: "", audio: { media: summer.id, part: "clip" } }] },
      { artistId: artist.id, slug: "unreleased", title: "Unreleased", releaseDate: "1979-08-01", tracks: [{ title: "Secret", length: null, lyrics: "", audio: { media: summer.id, part: "full" } }] },
    ])
    .returning();
  const context: ComponentContext = { db, artistId: artist.id, siteId: site.id, basePath: "/", pageNumber: 1, query: new URLSearchParams(), now: new Date("2026-12-13T12:00:00Z"), detail: null, detailPatterns: {} };
  return { workspace, site, ep, kicks, summer, context };
}

const settings = (change: Partial<Parameters<NonNullable<typeof audioPlayerComponent.load>>[0]> = {}) => ({ ...audioPlayerComponent.defaults, ...change });

describe("the Audio player Component", () => {
  it("shows nothing on a Standard Site, and plays only published Releases' uploaded audio on Plus", async () => {
    const { site, ep, kicks, summer, context } = await given();
    expect(await audioPlayerComponent.load!(settings(), context)).toBeNull();
    await db.update(sites).set({ plan: "plus" }).where(eq(sites.id, site.id));

    expect(await audioPlayerComponent.load!(settings(), context)).toEqual([{ src: `/_media/${summer.id}/original`, title: "Here Comes the Summer", release: "Here Comes the Summer", clip: true }]);
    expect(await audioPlayerComponent.load!(settings({ source: "release", release: ep.id }), context)).toEqual([
      { src: `/_media/${kicks.id}/web.mp3`, title: "Teenage Kicks", release: "Teenage Kicks EP", clip: false },
    ]);
    expect(await audioPlayerComponent.load!(settings({ source: "release", release: "" }), context)).toEqual([]);
    expect(
      await audioPlayerComponent.load!(settings({ source: "picked", picked: "summer | here comes the summer\nunreleased | Secret\nteenage-kicks | Smarter Than U\nteenage-kicks | Teenage Kicks" }), context),
    ).toMatchObject([{ title: "Here Comes the Summer" }, { title: "Teenage Kicks" }]);
  });

  it("reads hand-picked tracks as one Release URL name | track title per line", () => {
    expect(parsePickedTracks("the-undertones | Teenage Kicks\n\n Hypnotised|My Perfect Cousin ")).toEqual([
      { release: "the-undertones", title: "Teenage Kicks" },
      { release: "hypnotised", title: "My Perfect Cousin" },
    ]);
    expect(parsePickedTracks("Teenage Kicks")).toBeNull();
    expect(parsePickedTracks("not a slug | Teenage Kicks")).toBeNull();
    expect(audioPlayerComponent.schema.safeParse(settings({ picked: "nope" })).success).toBe(false);
  });

  it("is in the list of what stops when the Site moves to Standard, once its frame shows one", async () => {
    const { workspace, site } = await given();
    const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
    expect(await whatStopsOnStandard(db, site.id)).toEqual([]);
    const frame = await openSiteFrame(db, owner, site.id);
    await addComponent(db, owner, frame.id, "audio-player");
    await publishPage(db, owner, frame.id);
    expect(await whatStopsOnStandard(db, site.id)).toEqual([{ feature: "Audio player", stops: [expect.stringContaining("hidden")] }]);
  });
});
