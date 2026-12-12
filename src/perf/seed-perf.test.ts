import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { gigsNeedingAttention, listGigs } from "../content/gigs";
import { newsNeedingAttention } from "../content/news";
import { releasesNeedingAttention } from "../content/releases";
import { photoGalleriesNeedingAttention } from "../content/photo-galleries";
import { videoGalleriesNeedingAttention } from "../content/video-galleries";
import { songsNeedingAttention } from "../content/songs";
import { PERF_SIZES, seedPerfContent } from "./seed-perf";

const db = useTestDb({ beforeEach, afterAll });

describe("the performance benchmark's Content", () => {
  it("is Undertones-sized, live, and passes the publish rules, so pages show what real ones would", { timeout: 30_000 }, async () => {
    const workspace = await givenWorkspace(db, { slug: "perf" });
    const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@perf.test", isOwner: true });
    const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
    await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "perf" });

    await seedPerfContent(db, "perf");

    expect((await listGigs(db, owner, artist.id, { page: { page: 1, size: 10 } })).total).toBe(PERF_SIZES.gigs);
    for (const attention of [newsNeedingAttention, gigsNeedingAttention, releasesNeedingAttention, photoGalleriesNeedingAttention, videoGalleriesNeedingAttention, songsNeedingAttention]) {
      expect((await attention.among(db, artist.id)).size).toBe(0);
    }
  });
});
