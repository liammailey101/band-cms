import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import { artistProfiles, artists, gigs, media, sites } from "../db/schema";
import { diskStorage, type MediaStorage } from "../media/storage";
import {
  addWizardPhotos,
  confirmWizardAnswers,
  deleteWizard,
  removeWizardPhoto,
  saveWizardArtist,
  saveWizardBrief,
  saveWizardFeatures,
  saveWizardPurpose,
  startWizard,
  wizardFor,
  wizardPhotoBytes,
  wizardsFor,
  WIZARD_PHOTOS_MAX,
} from "./site-wizards";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;
beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-wizard-")));
});

async function photo(name = "band.jpg") {
  const bytes = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#224466" } }).jpeg().toBuffer();
  return new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });
}

async function given() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const other = await givenArtist(db, { workspaceId: workspace.id, name: "Other Band" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
  return { workspace, owner, designer, editor, artist, other };
}

describe("New Site wizard", () => {
  it("saves each step as it is sent, and makes no Site, Artist or media item", async () => {
    const { owner } = await given();
    const id = await startWizard(db, owner, { newArtistName: " The Rocking Hum ", genre: "Punk" });
    await addWizardPhotos(db, owner, id, [await photo(), new File([], "")], storage);
    await saveWizardPurpose(db, owner, id, "touring");
    await saveWizardBrief(db, owner, id, "  Loud, raw, Derry. ");

    const wizard = await wizardFor(db, owner, id);
    expect(wizard).toMatchObject({ artistName: "The Rocking Hum", genre: "Punk", purpose: "touring", brief: "Loud, raw, Derry.", featuresChosen: false });
    expect(wizard.photos).toHaveLength(1);
    expect(wizard.features).toEqual(["news", "gigs", "photos", "about", "mailing-list"]);
    expect(wizard.missing).toEqual(["features"]);

    expect(await db.select().from(artists).where(eq(artists.name, "The Rocking Hum"))).toHaveLength(0);
    expect(await db.select().from(sites)).toHaveLength(0);
    expect(await db.select().from(media)).toHaveLength(0);
  });

  it("suggests features from the Artist's own Content", async () => {
    const { designer, artist } = await given();
    await db.insert(gigs).values({ artistId: artist.id, slug: "ulster-hall", date: "2026-05-03", venue: "Ulster Hall" });
    const id = await startWizard(db, designer, { artistId: artist.id });
    await saveWizardPurpose(db, designer, id, "official-site");
    const { features } = await wizardFor(db, designer, id);
    expect(features).toContain("gigs");
    expect(features).not.toContain("news");
  });

  it("lets only owners name a new Artist, and Designers only pick Artists they design for", async () => {
    const { designer, editor, other, artist } = await given();
    await expect(startWizard(db, designer, { newArtistName: "New Band" })).rejects.toMatchObject({ code: "wizard-new-artist-owners-only" });
    await expect(startWizard(db, designer, { artistId: other.id })).rejects.toMatchObject({ code: "wizard-artist-not-allowed" });
    await expect(startWizard(db, editor, { artistId: artist.id })).rejects.toMatchObject({ code: "wizard-not-allowed" });
  });

  it("shows Designers only their own wizards; owners see all", async () => {
    const { owner, designer, artist } = await given();
    const mine = await startWizard(db, designer, { artistId: artist.id });
    const owners = await startWizard(db, owner, { artistId: artist.id });
    expect((await wizardsFor(db, designer)).map((w) => w.id)).toEqual([mine]);
    expect((await wizardsFor(db, owner)).map((w) => w.id).sort()).toEqual([mine, owners].sort());
    await expect(wizardFor(db, designer, owners)).rejects.toMatchObject({ code: "wizard-not-found" });
  });

  it("refuses Plus features and unknown ones, and needs at least one", async () => {
    const { owner, artist } = await given();
    const id = await startWizard(db, owner, { artistId: artist.id });
    await expect(saveWizardFeatures(db, owner, id, ["news", "audio-player"])).rejects.toMatchObject({ code: "wizard-feature-needs-plus" });
    await expect(saveWizardFeatures(db, owner, id, ["juggling"])).rejects.toMatchObject({ code: "wizard-feature-unknown" });
    await expect(saveWizardFeatures(db, owner, id, [])).rejects.toMatchObject({ code: "wizard-features-missing" });
    await saveWizardFeatures(db, owner, id, ["news", "gigs", "news"]);
    expect((await wizardFor(db, owner, id)).features).toEqual(["news", "gigs"]);
  });

  it("asks again for features when the Artist changes", async () => {
    const { owner, artist, other } = await given();
    const id = await startWizard(db, owner, { artistId: artist.id });
    await saveWizardFeatures(db, owner, id, ["news"]);
    await saveWizardArtist(db, owner, id, { artistId: other.id });
    expect((await wizardFor(db, owner, id)).featuresChosen).toBe(false);
  });

  it("keeps the chosen features when step 1 is sent again for the same Artist", async () => {
    const { owner, artist } = await given();
    const id = await startWizard(db, owner, { artistId: artist.id });
    await saveWizardFeatures(db, owner, id, ["news"]);
    await saveWizardArtist(db, owner, id, { artistId: artist.id, genre: "Punk" });
    expect(await wizardFor(db, owner, id)).toMatchObject({ featuresChosen: true, features: ["news"], genre: "Punk" });
  });

  it("takes the genre from the Artist's profile when none is given", async () => {
    const { owner, artist } = await given();
    await db.insert(artistProfiles).values({ artistId: artist.id, genre: "Punk rock" });
    const id = await startWizard(db, owner, { artistId: artist.id });
    expect((await wizardFor(db, owner, id)).genre).toBe("Punk rock");
  });

  it("keeps at most five photos, removes one, and serves their bytes to those who may see the wizard", async () => {
    const { owner } = await given();
    const id = await startWizard(db, owner, { newArtistName: "New Band" });
    await addWizardPhotos(db, owner, id, await Promise.all(Array.from({ length: WIZARD_PHOTOS_MAX }, () => photo())), storage);
    await expect(addWizardPhotos(db, owner, id, [await photo()], storage)).rejects.toMatchObject({ code: "wizard-photos-too-many" });
    const [first] = (await wizardFor(db, owner, id)).photos;
    expect((await wizardPhotoBytes(db, owner, id, first.id, storage))?.contentType).toBe("image/jpeg");
    await removeWizardPhoto(db, owner, id, first.id, storage);
    expect((await wizardFor(db, owner, id)).photos).toHaveLength(WIZARD_PHOTOS_MAX - 1);
    expect(await wizardPhotoBytes(db, owner, id, first.id, storage)).toBeNull();
  });

  it("refuses files that are not pictures", async () => {
    const { owner } = await given();
    const id = await startWizard(db, owner, { newArtistName: "New Band" });
    await expect(addWizardPhotos(db, owner, id, [new File(["hello"], "notes.txt")], storage)).rejects.toMatchObject({ code: "wizard-photo-unsupported" });
  });

  it("confirms answers only once the required steps are answered", async () => {
    const { owner, artist } = await given();
    const id = await startWizard(db, owner, { artistId: artist.id });
    await expect(confirmWizardAnswers(db, owner, id)).rejects.toMatchObject({ code: "wizard-step-missing", field: "purpose" });
    await saveWizardPurpose(db, owner, id, "archive");
    await saveWizardFeatures(db, owner, id, ["songs"]);
    await confirmWizardAnswers(db, owner, id);
    expect((await wizardFor(db, owner, id)).checkedAt).not.toBeNull();
  });

  it("asks for the answers to be checked again after any change", async () => {
    const { owner, artist } = await given();
    const id = await startWizard(db, owner, { artistId: artist.id });
    await saveWizardPurpose(db, owner, id, "archive");
    await saveWizardFeatures(db, owner, id, ["songs"]);
    await confirmWizardAnswers(db, owner, id);
    await saveWizardBrief(db, owner, id, "Keep it simple.");
    expect((await wizardFor(db, owner, id)).checkedAt).toBeNull();
  });

  it("lets the step list reach every step up to the first required one unanswered, and carries on from there", async () => {
    const { owner, artist } = await given();
    const id = await startWizard(db, owner, { artistId: artist.id });
    const fresh = await wizardFor(db, owner, id);
    expect([...fresh.reachable]).toEqual(["artist", "photos", "purpose"]);
    expect([...fresh.answered]).toEqual(["artist"]);
    expect((await wizardsFor(db, owner))[0].resumeStep).toBe("purpose");

    await saveWizardPurpose(db, owner, id, "archive");
    await saveWizardFeatures(db, owner, id, ["songs"]);
    expect([...(await wizardFor(db, owner, id)).reachable]).toEqual(["artist", "photos", "purpose", "features", "brief", "images", "links", "questions", "check"]);
    expect((await wizardsFor(db, owner))[0].resumeStep).toBe("check");
  });

  it("deletes a wizard with its photos", async () => {
    const { owner } = await given();
    const id = await startWizard(db, owner, { newArtistName: "New Band" });
    await addWizardPhotos(db, owner, id, [await photo()], storage);
    const [p] = (await wizardFor(db, owner, id)).photos;
    await deleteWizard(db, owner, id, storage);
    expect(await storage.get(`${id}/${p.id}/wizard`)).toBeNull();
    await expect(wizardFor(db, owner, id)).rejects.toMatchObject({ code: "wizard-not-found" });
  });
});
