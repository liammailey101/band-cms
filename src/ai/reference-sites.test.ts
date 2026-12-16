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
import { designDirections, designReferenceSites, designSessions } from "../db/schema";
import { diskStorage, type MediaStorage } from "../media/storage";
import { directionsMessage } from "./design-instructions";
import { grantCreator } from "./creator-purchase";
import { answerReferenceSite, startDesignSession } from "./design-sessions";
import { referenceSitesOf, type SentReferenceSite } from "./reference-sites";
import { standInSiteCapture, type SiteCapture } from "./site-capture";
import { standInDesignModel } from "./stand-in-design-model";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;
beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-references-")));
});

async function screenshot(name: string) {
  const bytes = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#2244cc" } }).png().toBuffer();
  return new File([new Uint8Array(bytes)], name, { type: "image/png" });
}

async function givenSite() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" });
  // Briefs on the Design with AI screen need the design sprint (#297).
  await grantCreator(db, site.id);
  return { designer, site };
}

/** A capture that records what it was asked to open. */
function recordingCapture(): SiteCapture & { opened: string[] } {
  const opened: string[] = [];
  return {
    opened,
    capture: (url) => {
      opened.push(url.href);
      return standInSiteCapture.capture(url);
    },
  };
}

const reference = (url: string, note = "", screenshots: File[] = []): SentReferenceSite => ({ url, note, screenshots });

describe("reference sites in a Design brief", () => {
  it("screenshots each site at desktop and phone widths, or uses the Designer's screenshots, and sends only the pictures with the notes", async () => {
    const { designer, site } = await givenSite();
    const model = standInDesignModel();
    const capture = recordingCapture();

    const id = await startDesignSession(
      db,
      designer,
      site.id,
      {
        brief: "punk",
        references: [reference("https://www.example.com/band", "The bold gig list"), reference("", ""), reference("https://other.example/", "The colours", [await screenshot("other.png")])],
      },
      model,
      { storage, capture },
    );

    expect(capture.opened).toEqual(["https://www.example.com/band"]);
    const rows = await db.select().from(designReferenceSites).where(eq(designReferenceSites.sessionId, id)).orderBy(designReferenceSites.number);
    expect(rows).toMatchObject([
      { number: 1, url: "https://www.example.com/band", note: "The bold gig list", status: "captured", shots: [{ view: "desktop" }, { view: "phone" }] },
      { number: 2, url: "https://other.example/", note: "The colours", status: "uploaded", shots: [{ view: "upload", mediaType: "image/png" }] },
    ]);
    const sent = model.requests.directions[0];
    expect(sent.references).toMatchObject([
      { number: 1, url: "https://www.example.com/band", note: "The bold gig list", shots: [{ view: "desktop", mediaType: "image/jpeg", base64: expect.any(String) }, { view: "phone" }] },
      { number: 2, shots: [{ view: "upload", mediaType: "image/png" }] },
    ]);
    // The model is told which pictures are which site's, and to take inspiration only.
    const message = directionsMessage(sent);
    expect(message).toContain("Reference site 1, https://www.example.com/band, in the pictures shown first (desktop width) and second (phone width): The bold gig list.");
    expect(message).toContain("Reference site 2, https://other.example/, in the pictures shown third (a screenshot the Designer took): The colours.");
    expect(message).toContain("never copy their words, pictures, logos or exact layout");
    expect(await db.select().from(designDirections).where(eq(designDirections.sessionId, id))).toHaveLength(3);
  });

  it("refuses addresses Band CMS won't open, too many sites, long notes and unusable screenshots, before anything is kept", async () => {
    const { designer, site } = await givenSite();
    const capture = recordingCapture();
    const start = (references: SentReferenceSite[]) => startDesignSession(db, designer, site.id, { brief: "punk", references }, standInDesignModel(), { storage, capture });

    for (const url of ["www.example.com", "ftp://example.com", "http://localhost:3000", "http://192.168.1.10/", "http://169.254.169.254/", ""]) {
      await expect(start([reference(url, "a note")]), url).rejects.toMatchObject({ code: "reference-url-invalid", field: "references" });
    }
    await expect(start([reference("https://a.example"), reference("https://b.example"), reference("https://c.example"), reference("https://d.example")])).rejects.toMatchObject({ code: "reference-sites-too-many" });
    await expect(start([reference("https://a.example", "x".repeat(501))])).rejects.toMatchObject({ code: "reference-note-too-long" });
    await expect(start([reference("https://a.example", "", [await screenshot("1.png"), await screenshot("2.png"), await screenshot("3.png")])])).rejects.toMatchObject({ code: "reference-screenshots-too-many" });
    await expect(start([reference("https://a.example", "", [new File(["not a picture"], "fake.png", { type: "image/png" })])])).rejects.toMatchObject({ code: "reference-screenshot-unsupported" });
    await expect(start([reference("https://a.example", "", [new File([new Uint8Array(5 * 1024 * 1024 + 1)], "big.png")])])).rejects.toMatchObject({ code: "reference-screenshot-too-big" });
    expect(capture.opened).toEqual([]);
    expect(await db.select().from(designSessions)).toEqual([]);
  });

  it("asks for screenshots of a site that couldn't be captured, and offers directions once each is answered", async () => {
    const { designer, site } = await givenSite();
    const model = standInDesignModel();
    const id = await startDesignSession(
      db,
      designer,
      site.id,
      { brief: "punk", references: [reference("https://blocked.example/", "The menu"), reference("https://blocked.other.example/", "The fonts")] },
      model,
      { storage, capture: standInSiteCapture },
    );
    expect(model.requests.directions).toEqual([]);
    const rows = await db.select().from(designReferenceSites).where(eq(designReferenceSites.sessionId, id)).orderBy(designReferenceSites.number);
    expect(rows.map((r) => r.status)).toEqual(["waiting", "waiting"]);

    const answer = (number: number, given: { screenshots: File[] } | "leave-out") => answerReferenceSite(db, designer, site.id, id, number, given, model, { storage });
    await expect(answer(1, { screenshots: [] })).rejects.toMatchObject({ code: "reference-screenshots-missing", field: "reference1" });
    await expect(answer(1, { screenshots: [new File(["no"], "x.png")] })).rejects.toMatchObject({ code: "reference-screenshot-unsupported", field: "reference1" });
    await answer(1, { screenshots: [await screenshot("menu.png")] });
    expect(model.requests.directions).toEqual([]);
    await expect(answer(1, { screenshots: [await screenshot("again.png")] })).rejects.toMatchObject({ code: "reference-not-waiting" });

    await answer(2, "leave-out");
    expect(model.requests.directions).toHaveLength(1);
    expect(model.requests.directions[0].references).toMatchObject([{ number: 1, note: "The menu", shots: [{ view: "upload" }] }]);
    expect((await referenceSitesOf(db, id, storage)).map((r) => r.number)).toEqual([1]);
    await expect(answer(2, "leave-out")).rejects.toMatchObject({ code: "reference-not-waiting" });
  });
});
