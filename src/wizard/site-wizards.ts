import { randomUUID } from "node:crypto";
import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import { mayOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { artistProfiles, artists, creatorAsks, gigs, newsPosts, photoGalleries, releases, siteWizardImages, siteWizardLinks, siteWizardPhotos, siteWizards, sites, songs, staff, videoGalleries } from "../db/schema";
import { inspectUpload } from "../media/inspect";
import { mediaStorage, type MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import { isPlusFeature, isSiteFeature, isSitePurpose, suggestedFeatures, type ContentKind, type SiteFeature, type SitePurpose } from "./site-features";

/**
 * The New Site wizard (CONTEXT.md: New Site wizard, #292): the steps that
 * gather a Design brief, saved as each step is sent so a Designer can leave
 * and come back. Owners may run it for any Artist, or name a new one;
 * Designers only for Artists whose design they may edit, and only see their
 * own wizards. Nothing becomes a Site, Artist or media item here: an owner's
 * build does that (#296).
 */

export const WIZARD_PHOTOS_MAX = 5;
export const WIZARD_PHOTO_MAX_BYTES = 10 * 1024 * 1024;
export const WIZARD_BRIEF_MAX_LENGTH = 4000;
export const ARTIST_NAME_MAX_LENGTH = 120;
export const GENRE_MAX_LENGTH = 100;

/** The wizard's steps in order: the answers, Check your answers, then the AI site creator's Design directions (#295). */
export const WIZARD_STEPS = [
  { id: "artist", label: "About the Artist", required: true },
  { id: "photos", label: "Photos for the Site", required: false },
  { id: "purpose", label: "What the Site is for", required: true },
  { id: "features", label: "Features", required: true },
  { id: "brief", label: "Your brief", required: false },
  { id: "images", label: "Images you like", required: false },
  { id: "links", label: "Sites you like", required: false },
  { id: "questions", label: "Design questions", required: false },
  { id: "check", label: "Check your answers", required: true },
  { id: "directions", label: "Design directions", required: true },
] as const;

/** Steps that are not answers: Check your answers, and what comes after it. */
const AFTER_ANSWERS: ReadonlySet<string> = new Set(["check", "directions"]);

export type WizardStepId = (typeof WIZARD_STEPS)[number]["id"];

export function isWizardStep(value: string): value is WizardStepId {
  return WIZARD_STEPS.some((s) => s.id === value);
}

/** The Artist a wizard is for: one already in the Workspace, or a new one by name (owners only). */
export type WizardArtist = { artistId: string; genre?: string } | { newArtistName: string; genre?: string };

type WizardRow = typeof siteWizards.$inferSelect;

/** Where a wizard photo's file is kept. */
export const wizardPhotoKey = (wizardId: string, photoId: string) => `${wizardId}/${photoId}/wizard`;

/** Whether this Staff member may start a New Site wizard at all: owners, and anyone who may edit some Artist's design. */
export async function mayStartWizard(db: Db, actor: Actor) {
  if (actor.isOwner) return true;
  return (await designableArtists(db, actor)).length > 0;
}

/** The Artists this Staff member may make a Site for, by name. */
export async function designableArtists(db: Db, actor: Actor) {
  const all = await db.select({ id: artists.id, name: artists.name }).from(artists).where(eq(artists.workspaceId, actor.workspaceId)).orderBy(asc(artists.name));
  const allowed = await Promise.all(all.map(async (a) => ((await mayOnArtist(db, actor, a.id, "edit-design")) ? a : null)));
  return allowed.filter((a) => a !== null);
}

/** The Artist answer checked: an Artist the actor may design for, or a new name from an owner. */
async function checkedArtist(db: Db, actor: Actor, input: WizardArtist) {
  const genre = (input.genre ?? "").trim();
  if (genre.length > GENRE_MAX_LENGTH) throw new WorkspaceError("wizard-genre-too-long", "genre");
  if ("newArtistName" in input) {
    if (!actor.isOwner) throw new WorkspaceError("wizard-new-artist-owners-only", "artist");
    const name = input.newArtistName.trim();
    if (!name) throw new WorkspaceError("wizard-artist-missing", "newArtistName");
    if (name.length > ARTIST_NAME_MAX_LENGTH) throw new WorkspaceError("wizard-artist-name-too-long", "newArtistName");
    return { artistId: null, newArtistName: name, genre };
  }
  if (!input.artistId) throw new WorkspaceError("wizard-artist-missing", "artist");
  if (!(await mayOnArtist(db, actor, input.artistId, "edit-design"))) throw new WorkspaceError("wizard-artist-not-allowed", "artist");
  return { artistId: input.artistId.toLowerCase(), newArtistName: null, genre };
}

/** Start a wizard with its first answer, the Artist. */
export async function startWizard(db: Db, actor: Actor, input: WizardArtist) {
  if (!(await mayStartWizard(db, actor))) throw new WorkspaceError("wizard-not-allowed");
  const artist = await checkedArtist(db, actor, input);
  const [row] = await db
    .insert(siteWizards)
    .values({ workspaceId: actor.workspaceId, createdBy: actor.id, ...artist })
    .returning({ id: siteWizards.id });
  log.info("wizard.started", { wizardId: row.id, newArtist: artist.newArtistName !== null });
  return row.id;
}

/** The wizard, if this Staff member may work on it (as a not-found refusal otherwise, so others' wizards look like ones that don't exist). */
export async function requireWizard(db: Db, actor: Actor, wizardId: string): Promise<WizardRow> {
  const [row] = isUuid(wizardId) ? await db.select().from(siteWizards).where(and(eq(siteWizards.id, wizardId), eq(siteWizards.workspaceId, actor.workspaceId))) : [];
  if (!row || !(await mayWorkOn(db, actor, row))) throw new WorkspaceError("wizard-not-found");
  return row;
}

/** Lock the wizard's row for the rest of the transaction, so counts, numbers and a build can't race. */
export async function lockWizard(tx: Pick<Db, "execute">, wizardId: string) {
  await tx.execute(sql`select 1 from ${siteWizards} where ${siteWizards.id} = ${wizardId} for update`);
}

/** Owners work on every wizard in the Workspace; others only on their own, while they may still edit that Artist's design. */
async function mayWorkOn(db: Db, actor: Actor, row: Pick<WizardRow, "createdBy" | "artistId">) {
  if (actor.isOwner) return true;
  if (row.createdBy !== actor.id || !row.artistId) return false;
  return mayOnArtist(db, actor, row.artistId, "edit-design");
}

/** Save answers. Any change takes back the confirmed Check your answers, which must be confirmed again. */
export async function saveAnswers(db: Db, wizardId: string, values: Partial<typeof siteWizards.$inferInsert>) {
  await db.update(siteWizards).set({ checkedAt: null, ...values, updatedAt: new Date() }).where(eq(siteWizards.id, wizardId));
}

export async function saveWizardArtist(db: Db, actor: Actor, wizardId: string, input: WizardArtist) {
  const row = await requireWizard(db, actor, wizardId);
  const artist = await checkedArtist(db, actor, input);
  // A redesign is for its Site's Artist (#301): only the kind of music can change.
  if (row.siteId && artist.artistId !== row.artistId) throw new WorkspaceError("redesign-artist-fixed", "artist");
  // Features were suggested from the old Artist's Content: a different Artist gets a fresh suggestion.
  const sameArtist = artist.artistId === row.artistId && artist.newArtistName === row.newArtistName;
  await saveAnswers(db, wizardId, sameArtist ? artist : { ...artist, features: null });
}

/** Add photos for the Site (empty file slots ignored), up to WIZARD_PHOTOS_MAX in all. Kept with the wizard only. */
export async function addWizardPhotos(
  db: Db,
  actor: Actor,
  wizardId: string,
  files: File[],
  storage: MediaStorage = mediaStorage(),
  options: { keepAnswersChecked?: boolean } = {},
): Promise<{ id: string; filename: string; width: number | null; height: number | null }[]> {
  await requireWizard(db, actor, wizardId);
  const given = files.filter((f) => f.size > 0);
  const [{ n }] = await db.select({ n: count() }).from(siteWizardPhotos).where(eq(siteWizardPhotos.wizardId, wizardId));
  if (n + given.length > WIZARD_PHOTOS_MAX) throw new WorkspaceError("wizard-photos-too-many", "photos");
  if (given.some((f) => f.size > WIZARD_PHOTO_MAX_BYTES)) throw new WorkspaceError("wizard-photo-too-big", "photos");
  const checked = await Promise.all(
    given.map(async (file) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const inspected = await inspectUpload(bytes);
      if (!inspected.ok || inspected.kind !== "image") throw new WorkspaceError("wizard-photo-unsupported", "photos");
      return { file, bytes, contentType: inspected.contentType, width: inspected.width ?? null, height: inspected.height ?? null };
    }),
  );
  const added = [];
  for (const photo of checked) {
    const id = randomUUID();
    const filename = photo.file.name.slice(0, 200) || "photo";
    await storage.put(wizardPhotoKey(wizardId, id), photo.bytes);
    await db.insert(siteWizardPhotos).values({ id, wizardId, filename, contentType: photo.contentType, size: photo.bytes.length });
    added.push({ id, filename, width: photo.width, height: photo.height });
  }
  // A photo sent for a Creator ask (#300) answers the creator: the answers stay checked.
  if (options.keepAnswersChecked) await db.update(siteWizards).set({ updatedAt: new Date() }).where(eq(siteWizards.id, wizardId));
  else await saveAnswers(db, wizardId, {});
  return added;
}

export async function removeWizardPhoto(db: Db, actor: Actor, wizardId: string, photoId: string, storage: MediaStorage = mediaStorage()) {
  await requireWizard(db, actor, wizardId);
  if (!isUuid(photoId)) return;
  const removed = await db.delete(siteWizardPhotos).where(and(eq(siteWizardPhotos.id, photoId), eq(siteWizardPhotos.wizardId, wizardId))).returning({ id: siteWizardPhotos.id });
  if (!removed.length) return;
  await storage.deleteFolder(`${wizardId}/${photoId.toLowerCase()}`);
  await saveAnswers(db, wizardId, {});
}

/** A wizard photo's bytes, for its thumbnail on the admin screens. */
export async function wizardPhotoBytes(db: Db, actor: Actor, wizardId: string, photoId: string, storage: MediaStorage = mediaStorage()) {
  await requireWizard(db, actor, wizardId);
  if (!isUuid(photoId)) return null;
  const [photo] = await db.select().from(siteWizardPhotos).where(and(eq(siteWizardPhotos.id, photoId), eq(siteWizardPhotos.wizardId, wizardId)));
  if (!photo) return null;
  const bytes = await storage.get(wizardPhotoKey(wizardId, photo.id));
  return bytes ? { bytes, contentType: photo.contentType } : null;
}

export async function saveWizardPurpose(db: Db, actor: Actor, wizardId: string, purpose: string) {
  await requireWizard(db, actor, wizardId);
  if (!isSitePurpose(purpose)) throw new WorkspaceError("wizard-purpose-missing", "purpose");
  await saveAnswers(db, wizardId, { purpose });
}

/**
 * The ticked features. A new Site starts on the Standard Plan, so Plus
 * features can't be ticked yet; they can be added once the Site is on Plus.
 */
export async function saveWizardFeatures(db: Db, actor: Actor, wizardId: string, ticked: string[]) {
  await requireWizard(db, actor, wizardId);
  const features = [...new Set(ticked)];
  if (features.some((f) => !isSiteFeature(f))) throw new WorkspaceError("wizard-feature-unknown", "features");
  if (features.some(isPlusFeature)) throw new WorkspaceError("wizard-feature-needs-plus", "features");
  if (features.length === 0) throw new WorkspaceError("wizard-features-missing", "features");
  await saveAnswers(db, wizardId, { features });
}

export async function saveWizardBrief(db: Db, actor: Actor, wizardId: string, brief: string) {
  await requireWizard(db, actor, wizardId);
  const text = brief.trim();
  if (text.length > WIZARD_BRIEF_MAX_LENGTH) throw new WorkspaceError("wizard-brief-too-long", "brief");
  await saveAnswers(db, wizardId, { brief: text });
}

/** How many of each kind of Content the Artist has, to suggest features. */
export async function contentCounts(db: Db, artistId: string): Promise<Record<ContentKind, number>> {
  const tables = { news: newsPosts, gigs, releases, songs, "photo-galleries": photoGalleries, "video-galleries": videoGalleries } as const;
  const entries = await Promise.all(
    Object.entries(tables).map(async ([kind, table]) => {
      const [{ n }] = await db.select({ n: count() }).from(table).where(eq(table.artistId, artistId));
      return [kind, n] as const;
    }),
  );
  return Object.fromEntries(entries) as Record<ContentKind, number>;
}

/** How many photos, inspiration images and links a wizard holds. */
type Held = { photos: number; images: number; links: number; ownSite: boolean };
const NOTHING_HELD: Held = { photos: 0, images: 0, links: 0, ownSite: false };

/** Whether a step has its answer saved (an optional step once it holds something). */
function answered(row: WizardRow, held: Held, step: WizardStepId) {
  switch (step) {
    case "artist":
      return Boolean(row.artistId || row.newArtistName);
    case "photos":
      return held.photos > 0;
    case "images":
      return held.images > 0;
    case "links":
      return held.links > 0;
    case "questions":
      // Matching the Artist's own site, there are none to answer.
      return held.ownSite || Object.keys(row.questionAnswers).length > 0;
    case "purpose":
      return Boolean(row.purpose);
    case "features":
      return Boolean(row.features?.length);
    case "brief":
      return Boolean(row.brief);
    case "check":
      return row.checkedAt !== null;
    case "directions":
      return row.directionRounds > 0;
  }
}

/** The required steps still unanswered. */
function missingSteps(row: WizardRow): WizardStepId[] {
  return WIZARD_STEPS.filter((s) => s.required && !AFTER_ANSWERS.has(s.id) && !answered(row, NOTHING_HELD, s.id)).map((s) => s.id);
}

/**
 * The steps a Designer can open from the step list: every step up to and
 * including the first required one still unanswered (optional steps can be
 * passed by), Check your answers once nothing required is missing, and the
 * Design directions once the answers are confirmed or directions were given.
 */
function reachableSteps(row: WizardRow): WizardStepId[] {
  const reachable: WizardStepId[] = [];
  for (const step of WIZARD_STEPS) {
    if (step.id === "directions" && !row.checkedAt && row.directionRounds === 0) break;
    reachable.push(step.id);
    if (step.required && !AFTER_ANSWERS.has(step.id) && !answered(row, NOTHING_HELD, step.id)) break;
  }
  return reachable;
}

/** Where to carry on a draft wizard: the first required step unanswered, else its directions once it has some, else Check your answers. */
function resumeStep(row: WizardRow): WizardStepId {
  return missingSteps(row)[0] ?? (row.directionRounds > 0 ? "directions" : "check");
}

/** Confirm the answers on Check your answers: refused, naming the first, while a required step is unanswered. */
export async function confirmWizardAnswers(db: Db, actor: Actor, wizardId: string) {
  const row = await requireWizard(db, actor, wizardId);
  const [first] = missingSteps(row);
  if (first) throw new WorkspaceError("wizard-step-missing", first);
  await saveAnswers(db, wizardId, { checkedAt: new Date() });
}

export type WizardView = Awaited<ReturnType<typeof wizardFor>>;

/** Everything a wizard screen shows. */
export async function wizardFor(db: Db, actor: Actor, wizardId: string) {
  const row = await requireWizard(db, actor, wizardId);
  const [artist] = row.artistId
    ? await db.select({ name: artists.name, genre: artistProfiles.genre }).from(artists).leftJoin(artistProfiles, eq(artistProfiles.artistId, artists.id)).where(eq(artists.id, row.artistId))
    : [];
  const [site] = row.siteId ? await db.select({ name: sites.name }).from(sites).where(eq(sites.id, row.siteId)) : [];
  const photos = await db.select({ id: siteWizardPhotos.id, filename: siteWizardPhotos.filename }).from(siteWizardPhotos).where(eq(siteWizardPhotos.wizardId, row.id)).orderBy(asc(siteWizardPhotos.createdAt));
  const counts = row.artistId ? await contentCounts(db, row.artistId) : {};
  const [[images], [links], [own]] = await Promise.all([
    db.select({ n: count() }).from(siteWizardImages).where(eq(siteWizardImages.wizardId, row.id)),
    db.select({ n: count() }).from(siteWizardLinks).where(eq(siteWizardLinks.wizardId, row.id)),
    db.select({ n: count() }).from(siteWizardLinks).where(and(eq(siteWizardLinks.wizardId, row.id), eq(siteWizardLinks.ownSite, true))),
  ]);
  const held: Held = { photos: photos.length, images: images.n, links: links.n, ownSite: own.n > 0 };
  const suggested: SiteFeature[] = row.purpose && isSitePurpose(row.purpose) ? suggestedFeatures(row.purpose, counts) : [];
  return {
    id: row.id,
    artistId: row.artistId,
    newArtistName: row.newArtistName,
    /** The Site a redesign is for (#301); null for a new Site. */
    siteId: row.siteId,
    siteName: site?.name ?? null,
    artistName: artist?.name ?? row.newArtistName ?? "",
    /** The genre given here, else the one on the Artist's profile (not asked twice). */
    genre: row.genre || artist?.genre || "",
    photos,
    purpose: (row.purpose as SitePurpose | null) ?? null,
    /** What to show ticked: the Designer's choice once made, else the suggestion. */
    features: (row.features as SiteFeature[] | null) ?? suggested,
    featuresChosen: row.features !== null,
    brief: row.brief,
    checkedAt: row.checkedAt,
    missing: missingSteps(row),
    /** Steps with an answer saved, marked done in the step list. */
    answered: new Set(WIZARD_STEPS.filter((s) => answered(row, held, s.id)).map((s) => s.id)),
    reachable: new Set(reachableSteps(row)),
    updatedAt: row.updatedAt,
  };
}

/** The wizards this Staff member can carry on: all of the Workspace's for owners, their own for others. Newest first. */
export async function wizardsFor(db: Db, actor: Actor) {
  const rows = await db
    .select({
      wizard: siteWizards,
      artistName: artists.name,
      siteName: sites.name,
      startedBy: staff.name,
      // The creator asked something not yet answered (#300).
      waiting: sql<boolean>`exists (select 1 from ${creatorAsks} where ${creatorAsks.wizardId} = ${siteWizards.id} and ${creatorAsks.answeredAt} is null)`,
    })
    .from(siteWizards)
    .leftJoin(artists, eq(artists.id, siteWizards.artistId))
    .leftJoin(staff, eq(staff.id, siteWizards.createdBy))
    .leftJoin(sites, eq(sites.id, siteWizards.siteId))
    .where(eq(siteWizards.workspaceId, actor.workspaceId))
    .orderBy(desc(siteWizards.updatedAt));
  const visible = [];
  for (const { wizard, artistName, siteName, startedBy, waiting } of rows) {
    if (!(await mayWorkOn(db, actor, wizard))) continue;
    const name = artistName ?? wizard.newArtistName ?? "";
    visible.push({ id: wizard.id, artistName: name, title: siteName ? `Redesign of ${siteName} (${name})` : `New Site for ${name}`, startedBy, updatedAt: wizard.updatedAt, resumeStep: waiting ? ("directions" as const) : resumeStep(wizard), waiting });
  }
  return visible;
}

export async function deleteWizard(db: Db, actor: Actor, wizardId: string, storage: MediaStorage = mediaStorage()) {
  const row = await requireWizard(db, actor, wizardId);
  await db.delete(siteWizards).where(eq(siteWizards.id, row.id));
  await storage.deleteFolder(row.id);
  log.info("wizard.deleted", { wizardId: row.id });
}
