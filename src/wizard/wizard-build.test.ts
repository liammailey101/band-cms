import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import type { PageChecker, PageToCheck } from "../ai/page-checks";
import { standInDesignModel } from "../ai/stand-in-design-model";
import { priceOfAnotherSite } from "../billing/billing";
import { artistProfiles, artists, designSessions, media, pages, sites, siteWizardPhotos, siteWizards, themeVersions } from "../db/schema";
import type { Email } from "../email/mailer";
import { diskStorage, type MediaStorage } from "../media/storage";
import { addWizardPhotos, confirmWizardAnswers, saveWizardBrief, saveWizardFeatures, saveWizardPurpose, startWizard, wizardPhotoKey } from "./site-wizards";
import { askOwnersToBuild, BUILD_ASK_AGAIN_AFTER_MS, buildWizardDirection } from "./wizard-build";
import { askWizardDirections, wizardDirectionsFor } from "./wizard-directions";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;
beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-build-")));
});

const now = new Date("2026-12-16T10:00:00Z");

async function photo(name = "band.jpg") {
  const bytes = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#224466" } }).jpeg().toBuffer();
  return new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });
}

async function given() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango", name: "Midnight Mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const owner2 = await givenStaff(db, { workspaceId: workspace.id, email: "owner2@x.test", isOwner: true });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test", name: "Dee Designer" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  return { workspace, owner, owner2, designer, artist };
}

/** A wizard with its directions asked for; the first direction's id. */
async function withDirections(actor: Awaited<ReturnType<typeof given>>["owner"], artist: { artistId: string } | { newArtistName: string }, photos = 0) {
  const wizardId = await startWizard(db, actor, { ...artist, genre: "Punk" });
  if (photos) await addWizardPhotos(db, actor, wizardId, await Promise.all(Array.from({ length: photos }, (_, i) => photo(`band-${i}.jpg`))), storage);
  await saveWizardPurpose(db, actor, wizardId, "touring");
  await saveWizardFeatures(db, actor, wizardId, ["news", "gigs"]);
  await saveWizardBrief(db, actor, wizardId, "Loud punk, please.");
  await confirmWizardAnswers(db, actor, wizardId);
  await askWizardDirections(db, actor, wizardId, standInDesignModel(), storage);
  const { directions } = await wizardDirectionsFor(db, actor, wizardId);
  return { wizardId, direction: directions[0] };
}

const site = { name: "Main site", subdomain: "undertones" };

describe("building a Design direction (#296)", () => {
  it("makes the Artist, the Site with Draft Pages on the direction's wireframes, an unpublished Theme with its CSS, and the photos in the library, then removes the wizard", async () => {
    const { owner } = await given();
    const { wizardId, direction } = await withDirections(owner, { newArtistName: "Dead Ponies" }, 2);
    const wizardPhotos = await db.select().from(siteWizardPhotos);

    const built = await buildWizardDirection(db, owner, wizardId, direction.id, site, { storage, gateway: null });

    const [artist] = await db.select().from(artists).where(eq(artists.id, built.artistId));
    expect(artist).toMatchObject({ name: "Dead Ponies" });
    const [made] = await db.select().from(sites).where(eq(sites.id, built.siteId));
    expect(made).toMatchObject({ name: "Main site", subdomain: "undertones", artistId: built.artistId, publishedThemeVersion: null });
    const sitePages = await db.select().from(pages).where(eq(pages.siteId, built.siteId));
    expect(sitePages.length).toBeGreaterThan(2);
    // Nothing is live until the Designer publishes.
    expect(sitePages.every((p) => p.publishedAt === null && p.draft !== null)).toBe(true);
    expect(sitePages.map((p) => p.path)).toEqual(expect.arrayContaining(["/", "/news", "/gigs"]));
    const [theme] = await db.select().from(themeVersions).where(eq(themeVersions.siteId, built.siteId));
    expect(theme).toMatchObject({ number: 1, customCss: direction.css });

    const photos = await db.select().from(media).where(eq(media.artistId, built.artistId));
    expect(photos).toHaveLength(2);
    expect(photos.every((p) => p.kind === "image" && p.altText === null)).toBe(true);
    const [profile] = await db.select().from(artistProfiles).where(eq(artistProfiles.artistId, built.artistId));
    expect(profile).toMatchObject({ genre: "Punk" });
    expect([...profile.heroImages].sort()).toEqual(photos.map((p) => p.id).sort());

    const [session] = await db.select().from(designSessions).where(eq(designSessions.id, built.sessionId));
    expect(session).toMatchObject({ siteId: built.siteId, brief: "Loud punk, please.", refinesSite: true });
    expect(await db.select().from(siteWizards)).toEqual([]);
    expect(await storage.get(wizardPhotoKey(wizardId, wizardPhotos[0].id))).toBeNull();
  });

  it("leaves an existing Artist's live profile as it is, putting the photos only in the media library", async () => {
    const { owner, artist } = await given();
    await db.insert(artistProfiles).values({ artistId: artist.id, heroImages: [] });
    const { wizardId, direction } = await withDirections(owner, { artistId: artist.id }, 1);
    const built = await buildWizardDirection(db, owner, wizardId, direction.id, site, { storage, gateway: null });
    const [profile] = await db.select().from(artistProfiles).where(eq(artistProfiles.artistId, artist.id));
    expect(built.artistId).toBe(artist.id);
    expect(profile.heroImages).toEqual([]);
    expect(await db.select().from(media).where(eq(media.artistId, artist.id))).toHaveLength(1);
  });

  it("lets only owners build", async () => {
    const { designer, artist } = await given();
    const { wizardId, direction } = await withDirections(designer, { artistId: artist.id });
    await expect(buildWizardDirection(db, designer, wizardId, direction.id, site, { storage, gateway: null })).rejects.toMatchObject({ code: "wizard-build-owners-only" });
  });

  it("leaves only the wizard when the build fails, with no photo files stored", async () => {
    const { owner, workspace, artist } = await given();
    await db.insert(sites).values({ artistId: artist.id, name: "Taken", subdomain: "undertones" });
    const { wizardId, direction } = await withDirections(owner, { newArtistName: "Dead Ponies" }, 1);

    await expect(buildWizardDirection(db, owner, wizardId, direction.id, site, { storage, gateway: null })).rejects.toMatchObject({ code: "address-taken", field: "subdomain" });

    expect(await db.select().from(artists).where(eq(artists.workspaceId, workspace.id))).toHaveLength(1);
    expect(await db.select().from(sites)).toHaveLength(1);
    expect(await db.select().from(media)).toEqual([]);
    expect(await db.select().from(siteWizards)).toHaveLength(1);
  });

  it("refuses a missing name or address before doing anything", async () => {
    const { owner } = await given();
    const { wizardId, direction } = await withDirections(owner, { newArtistName: "Dead Ponies" });
    await expect(buildWizardDirection(db, owner, wizardId, direction.id, { name: "", subdomain: "" }, { storage, gateway: null })).rejects.toMatchObject({
      problems: expect.arrayContaining([expect.objectContaining({ field: "name" }), expect.objectContaining({ field: "subdomain" })]),
    });
  });

  it("runs the Design check on the built Site's Pages", async () => {
    const { owner } = await given();
    const { wizardId, direction } = await withDirections(owner, { newArtistName: "Dead Ponies" });
    const calls: PageToCheck[][] = [];
    const checker: PageChecker = { check: async (p) => (calls.push(p), { ok: true, failures: [] }) };
    const built = await buildWizardDirection(db, owner, wizardId, direction.id, site, { storage, gateway: null, check: { checker, siteOrigin: () => "http://undertones.bandcms.test", now } });
    expect(calls[0].map((p) => p.path)).toEqual(expect.arrayContaining(["/", "/news"]));
    const [made] = await db.select().from(sites).where(eq(sites.id, built.siteId));
    expect(made.designCheck).toMatchObject({ state: "passed" });
  });
});

describe("the price an owner sees before building", () => {
  it("is the bill now and with one more Standard Site", async () => {
    const { workspace, artist } = await given();
    await db.insert(sites).values({ artistId: artist.id, name: "One", subdomain: "one" });
    const price = await priceOfAnotherSite(db, workspace.id, { now });
    expect(price.before).toMatchObject({ kind: "priced", sites: 1, totalPence: 1200 });
    expect(price.after).toMatchObject({ kind: "priced", sites: 2, totalPence: 2400 });
  });
});

describe("a Designer asking the owners to build", () => {
  it("emails every owner a link, at most once an hour per wizard", async () => {
    const { designer, artist } = await given();
    const { wizardId, direction } = await withDirections(designer, { artistId: artist.id });
    const sent: Email[] = [];
    const mailer = { send: async (email: Email) => void sent.push(email) };
    const ask = (at: Date) => askOwnersToBuild(db, mailer, designer, wizardId, direction.id, { link: "https://admin.test/x", now: at });

    expect(await ask(now)).toBe(2);
    expect(sent.map((e) => e.to).sort()).toEqual(["owner2@x.test", "owner@x.test"]);
    expect(sent[0]).toMatchObject({ kind: "wizard-build-ask", staffName: "Dee Designer", artistName: "The Undertones", workspaceName: "Midnight Mango", link: "https://admin.test/x" });
    await expect(ask(new Date(now.getTime() + 60_000))).rejects.toMatchObject({ code: "wizard-build-asked-recently" });
    expect(await ask(new Date(now.getTime() + BUILD_ASK_AGAIN_AFTER_MS))).toBe(2);
  });
});
