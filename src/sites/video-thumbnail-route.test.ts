import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenSite } from "../../tests/fixtures";
import { videoGalleries } from "../db/schema";
import { videoThumbnailResponse } from "./video-thumbnail-route";

const db = useTestDb({ beforeEach, afterAll });

const still = async () => new Uint8Array(await sharp({ create: { width: 480, height: 360, channels: 3, background: "#cc3344" } }).jpeg().toBuffer());

async function givenSiteWithVideo() {
  const site = await givenSite(db, { subdomain: "undertones" });
  await db.insert(videoGalleries).values({
    artistId: site.artistId,
    slug: "tv",
    title: "On TV",
    date: "1979-01-01",
    publishedAt: new Date(),
    videos: [{ source: "youtube", ref: "aaaaaaaaaaa", title: "Teenage Kicks", description: "", captions: null }],
  });
  return site;
}

const ask = (id: string, fetcher: (url: string) => Promise<Response>) =>
  videoThumbnailResponse(new Request(`http://undertones.bandcms.test/_video-thumbnail/${id}`, { headers: { host: "undertones.bandcms.test" } }), id, {
    db,
    fetcher,
    platform: "bandcms.test",
  });

describe("video poster route", () => {
  it("serves a 16:9 JPEG poster of a video in a published gallery, cached for a week", async () => {
    await givenSiteWithVideo();
    const bytes = await still();
    const response = await ask("aaaaaaaaaaa", async () => new Response(Buffer.from(bytes)));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/jpeg");
    expect(response.headers.get("cache-control")).toBe("public, max-age=604800");
    const { width, height } = await sharp(new Uint8Array(await response.arrayBuffer())).metadata();
    expect({ width, height }).toEqual({ width: 480, height: 270 });
  });

  it("refuses videos the Artist doesn't show, without asking YouTube", async () => {
    await givenSiteWithVideo();
    let asked = 0;
    const fetcher = async () => {
      asked++;
      return new Response(Buffer.from(await still()));
    };
    expect((await ask("bbbbbbbbbbb", fetcher)).status).toBe(404);
    expect((await ask("../../x", fetcher)).status).toBe(404);
    expect(asked).toBe(0);
  });

  it("serves a blank poster when YouTube has no still, or can't be reached (cached briefly, to try again)", async () => {
    await givenSiteWithVideo();
    const none = await ask("aaaaaaaaaaa", async () => new Response("", { status: 404 }));
    expect([none.status, none.headers.get("content-type"), none.headers.get("cache-control")]).toEqual([200, "image/png", "public, max-age=86400"]);
    const failed = await ask("aaaaaaaaaaa", async () => {
      throw new Error("timed out");
    });
    expect([failed.status, failed.headers.get("content-type"), failed.headers.get("cache-control")]).toEqual([200, "image/png", "public, max-age=300"]);
    expect((await sharp(new Uint8Array(await failed.arrayBuffer())).metadata()).width).toBe(1);
  });
});
