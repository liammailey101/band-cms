import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { setStaffRoles } from "../admin/staff";
import { componentRegistry } from "../components/registry";
import { designBriefImages, designSessions, media } from "../db/schema";
import { diskStorage, type MediaStorage } from "../media/storage";
import { findBaseTemplate } from "../templates/base-templates";
import { briefImagesOf } from "./design-brief-images";
import { mixDirections, startDesignSession } from "./design-sessions";
import { checkStep } from "./design-steps";
import { pictureFieldOf } from "./placed-images";
import { RECORDED_DIRECTIONS } from "./recorded-designs";
import { standInDesignModel } from "./stand-in-design-model";
import { grantCreator } from "./creator-purchase";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;
beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-brief-")));
});

async function photo(name: string) {
  const bytes = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#cc2200" } }).jpeg().toBuffer();
  return new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });
}

async function givenSite() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" });
  // The AI site creator is paid for on this Site (#215: src/ai/creator-purchase.test.ts covers paying).
  await grantCreator(db, site.id);
  return { designer, artist, site };
}

const [punk] = RECORDED_DIRECTIONS.map((r) => r.design);
/** The first page of a template with a picture setting. */
const picturePage = (templateId: string) => findBaseTemplate(templateId)!.pages.find((p) => p.components.some((c) => pictureFieldOf(c.type)))!;

describe("images in a Design brief", () => {
  it("keeps every image with the session only, never in the media library, and sends all with their notes", async () => {
    const { designer, artist, site } = await givenSite();
    const model = standInDesignModel();

    const id = await startDesignSession(
      db,
      designer,
      site.id,
      {
        brief: "punk",
        images: [
          { file: await photo("poster.jpg"), note: "The torn-paper type" },
          { file: await photo("band.jpg"), note: "Our new band photo" },
          { file: new File([], ""), note: "" },
        ],
      },
      model,
      { storage },
    );

    const rows = await db.select().from(designBriefImages).where(eq(designBriefImages.sessionId, id)).orderBy(designBriefImages.number);
    expect(rows).toMatchObject([
      { number: 1, filename: "poster.jpg", note: "The torn-paper type", mediaId: null },
      { number: 2, filename: "band.jpg", note: "Our new band photo", mediaId: null },
    ]);
    expect(await db.select().from(media).where(eq(media.artistId, artist.id))).toEqual([]);
    expect(model.requests.directions[0].images).toMatchObject([
      { number: 1, name: "poster.jpg", note: "The torn-paper type", mediaType: "image/jpeg", mediaId: null, base64: expect.any(String) },
      { number: 2, name: "band.jpg", note: "Our new band photo", mediaId: null },
    ]);
    expect((await briefImagesOf(db, id, storage)).map((i) => i.name)).toEqual(["poster.jpg", "band.jpg"]);
  });

  it("refuses too many images, other files, big ones and long notes", async () => {
    const { designer, site } = await givenSite();
    const start = (images: { file: File; note: string }[]) => startDesignSession(db, designer, site.id, { brief: "punk", images }, standInDesignModel(), { storage });
    const one = async (note = "") => ({ file: await photo("a.jpg"), note });

    await expect(start(await Promise.all([one(), one(), one(), one(), one()]))).rejects.toMatchObject({ code: "brief-images-too-many", field: "images" });
    await expect(start([{ file: new File(["%PDF"], "a.pdf", { type: "application/pdf" }), note: "" }])).rejects.toMatchObject({ code: "brief-image-unsupported" });
    await expect(start([{ file: new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.png", { type: "image/png" }), note: "" }])).rejects.toMatchObject({ code: "brief-image-too-big" });
    await expect(start([await one("x".repeat(501))])).rejects.toMatchObject({ code: "brief-note-too-long" });
    // Judged by its bytes, not the type the browser gave it; no brief is left behind.
    await expect(start([{ file: new File(["not a picture"], "fake.png", { type: "image/png" }), note: "" }])).rejects.toMatchObject({ code: "brief-image-unsupported", field: "images" });
    expect(await db.select().from(designSessions)).toEqual([]);
  });

  it("refuses a mix that places a brief image (they are inspiration only)", async () => {
    const { designer, site } = await givenSite();
    const id = await startDesignSession(db, designer, site.id, { brief: "punk", images: [{ file: await photo("poster.jpg"), note: "" }] }, standInDesignModel(), { storage });
    const model = standInDesignModel({ mixes: [{ ...punk, placements: [{ mediaId: "00000000-0000-0000-0000-000000000000", path: picturePage(punk.templateId).path }] }, punk] });

    expect(await mixDirections(db, designer, site.id, id, { instruction: "1 please" }, model)).toBe(4);
    expect(model.requests.mixes[1].retry?.problem).toMatch(/not a brief image/);
  });

  it("lets a refining step set a picture setting only to a ticked image", async () => {
    const pages = [{ pageId: "p", path: "/", title: "Home", stored: null, draft: { path: "/", title: "Home", seoTitle: null, seoDescription: null, components: [{ id: "c", type: "hero-banner", props: { ...(componentRegistry.get("hero-banner")!.defaults as Record<string, unknown>), heading: "Hi" } }] } }];
    const answer = (image: string) => ({ reply: "", css: "", componentChanges: [{ path: "/", componentId: "c", props: JSON.stringify({ image }) }] });
    const ticked = "11111111-1111-4111-8111-111111111111";

    expect(checkStep(answer(ticked), pages, new Set([ticked]))).toMatchObject({ ok: true });
    expect(checkStep(answer("22222222-2222-4222-8222-222222222222"), pages, new Set([ticked]))).toMatchObject({ ok: false });
  });
});
