import { and, asc, count, eq } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { BRIEF_IMAGE_MAX_BYTES, BRIEF_NOTE_MAX_LENGTH, pictureTypeOf } from "../ai/design-brief-images";
import type { BriefImage, ReferenceSite } from "../ai/design-model";
import { webAddressOf } from "../ai/public-address";
import { checkScreenshots } from "../ai/reference-sites";
import type { ReferenceShot, SiteCapture } from "../ai/site-capture";
import type { Db } from "../db/client";
import { siteWizardImages, siteWizardLinks, siteWizards, type InspirationTag, type ReferenceShotKept } from "../db/schema";
import { mediaStorage, type MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import { INSPIRATION_TAGS, isInspirationTag } from "./inspiration-tags";
import { requireWizard, saveAnswers } from "./site-wizards";

/**
 * Inspiration in the New Site wizard (#293, CONTEXT.md: Design brief): up to
 * five images and five reference sites, each with the Designer's note and
 * tags on what to take from it. All of it is inspiration only and never put
 * on the Site (ADR 0014), except that one link may be the Artist's own
 * current site, to match its look, once the Designer confirms the Artist owns
 * it (recorded with who and when).
 */

export const WIZARD_IMAGES_MAX = 5;
export const WIZARD_LINKS_MAX = 5;
const LINK_URL_MAX_LENGTH = 2000;

/** Tags as sent (repeats dropped), refused if any is unknown. */
function checkedTags(sent: string[]): InspirationTag[] {
  const tags = [...new Set(sent)];
  if (!tags.every(isInspirationTag)) throw new WorkspaceError("wizard-tag-unknown", "tags");
  return INSPIRATION_TAGS.map((t) => t.id).filter((id) => tags.includes(id));
}

function checkedNote(note: string) {
  const text = note.trim();
  if (text.length > BRIEF_NOTE_MAX_LENGTH) throw new WorkspaceError("wizard-note-too-long", "note");
  return text;
}

const imageKey = (wizardId: string, imageId: string) => `${wizardId}/${imageId}/inspiration`;
const shotKey = (wizardId: string, linkId: string, index: number) => `${wizardId}/${linkId}/shot${index}`;

export type SentInspirationImage = { file: File | null; note: string; tags: string[] };

/** Add one inspiration image with its note and tags. */
export async function addWizardImage(db: Db, actor: Actor, wizardId: string, sent: SentInspirationImage, storage: MediaStorage = mediaStorage()) {
  await requireWizard(db, actor, wizardId);
  if ((await held(db, siteWizardImages, wizardId)) >= WIZARD_IMAGES_MAX) throw new WorkspaceError("wizard-images-too-many", "image");
  if (!sent.file || sent.file.size === 0) throw new WorkspaceError("wizard-image-missing", "image");
  if (sent.file.size > BRIEF_IMAGE_MAX_BYTES) throw new WorkspaceError("brief-image-too-big", "image");
  const note = checkedNote(sent.note);
  const tags = checkedTags(sent.tags);
  const bytes = new Uint8Array(await sent.file.arrayBuffer());
  const mediaType = await pictureTypeOf(bytes);
  if (!mediaType) throw new WorkspaceError("brief-image-unsupported", "image");
  const filename = sent.file.name.slice(0, 200) || "image";
  await db.transaction(async (tx) => {
    // One addition at a time per wizard, so two at once can't pass the limit.
    await lockWizard(tx, wizardId);
    if ((await held(tx, siteWizardImages, wizardId)) >= WIZARD_IMAGES_MAX) throw new WorkspaceError("wizard-images-too-many", "image");
    const [{ id }] = await tx.insert(siteWizardImages).values({ wizardId, filename, contentType: mediaType, size: bytes.length, note, tags }).returning({ id: siteWizardImages.id });
    await storage.put(imageKey(wizardId, id), bytes);
  });
  await saveAnswers(db, wizardId, {});
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

async function lockWizard(tx: Tx, wizardId: string) {
  await tx.select({ id: siteWizards.id }).from(siteWizards).where(eq(siteWizards.id, wizardId)).for("update");
}

async function held(db: Db | Tx, table: typeof siteWizardImages | typeof siteWizardLinks, wizardId: string) {
  const [{ n }] = await db.select({ n: count() }).from(table).where(eq(table.wizardId, wizardId));
  return n;
}

export async function removeWizardImage(db: Db, actor: Actor, wizardId: string, imageId: string, storage: MediaStorage = mediaStorage()) {
  await requireWizard(db, actor, wizardId);
  if (!isUuid(imageId)) return;
  const removed = await db.delete(siteWizardImages).where(and(eq(siteWizardImages.id, imageId), eq(siteWizardImages.wizardId, wizardId))).returning({ id: siteWizardImages.id });
  if (!removed.length) return;
  await storage.deleteFolder(`${wizardId}/${removed[0].id}`);
  await saveAnswers(db, wizardId, {});
}

/** An inspiration image's bytes, for its thumbnail on the admin screens. */
export async function wizardImageBytes(db: Db, actor: Actor, wizardId: string, imageId: string, storage: MediaStorage = mediaStorage()) {
  await requireWizard(db, actor, wizardId);
  if (!isUuid(imageId)) return null;
  const [image] = await db.select().from(siteWizardImages).where(and(eq(siteWizardImages.id, imageId), eq(siteWizardImages.wizardId, wizardId)));
  if (!image) return null;
  const bytes = await storage.get(imageKey(wizardId, image.id));
  return bytes ? { bytes, contentType: image.contentType } : null;
}

export type SentInspirationLink = {
  url: string;
  note: string;
  tags: string[];
  /** "This is our own site, match its look". */
  ownSite: boolean;
  /** The Designer confirms the Artist owns it: needed with ownSite. */
  ownSiteConfirmed: boolean;
  screenshots: File[];
};

/**
 * Add one reference site. Band CMS screenshots it unless the Designer gave
 * screenshots; one it can't capture waits for the Designer's screenshots,
 * or to be left out. Returns whether it is waiting.
 */
export async function addWizardLink(db: Db, actor: Actor, wizardId: string, sent: SentInspirationLink, capture: SiteCapture, storage: MediaStorage = mediaStorage()) {
  await requireWizard(db, actor, wizardId);
  const url = sent.url.trim().length <= LINK_URL_MAX_LENGTH ? webAddressOf(sent.url) : null;
  if (!url) throw new WorkspaceError("reference-url-invalid", "url");
  const note = checkedNote(sent.note);
  const tags = checkedTags(sent.tags);
  if (sent.ownSite && !sent.ownSiteConfirmed) throw new WorkspaceError("wizard-own-site-unconfirmed", "ownSiteConfirmed");
  const uploaded = await screenshotsFor(sent.screenshots, "screenshots");
  await checkLinkRoom(db, wizardId, sent.ownSite);

  let status: "uploaded" | "captured" | "waiting" = "uploaded";
  let shots: ReferenceShot[] = uploaded;
  if (uploaded.length === 0) {
    const result = await capture.capture(url);
    if (!result.ok) log.info("wizard.link_capture_failed", { wizardId, reason: result.reason });
    status = result.ok ? "captured" : "waiting";
    shots = result.ok ? result.shots : [];
  }
  await db.transaction(async (tx) => {
    // Checked again under the wizard's lock: the capture above can take a while.
    await lockWizard(tx, wizardId);
    await checkLinkRoom(tx, wizardId, sent.ownSite);
    const [{ id }] = await tx
      .insert(siteWizardLinks)
      .values({
        wizardId,
        url: url.href,
        note,
        tags,
        status,
        ownSite: sent.ownSite,
        ownSiteConfirmedBy: sent.ownSite ? actor.id : null,
        ownSiteConfirmedAt: sent.ownSite ? new Date() : null,
      })
      .returning({ id: siteWizardLinks.id });
    await tx.update(siteWizardLinks).set({ shots: await keepShots(wizardId, id, shots, storage) }).where(eq(siteWizardLinks.id, id));
  });
  if (sent.ownSite) log.info("wizard.own_site_confirmed", { wizardId, staffId: actor.id });
  await saveAnswers(db, wizardId, {});
  return status === "waiting";
}

/** Room for one more site: under the limit, and no second own site. */
async function checkLinkRoom(db: Db | Tx, wizardId: string, ownSite: boolean) {
  const links = await db.select({ ownSite: siteWizardLinks.ownSite }).from(siteWizardLinks).where(eq(siteWizardLinks.wizardId, wizardId));
  if (links.length >= WIZARD_LINKS_MAX) throw new WorkspaceError("wizard-links-too-many", "url");
  if (ownSite && links.some((l) => l.ownSite)) throw new WorkspaceError("wizard-own-site-taken", "url");
}

/** Screenshots, with their problems told against the field they came from. */
async function screenshotsFor(files: File[], field: string) {
  try {
    return await checkScreenshots(files);
  } catch (error) {
    if (error instanceof WorkspaceError) throw new WorkspaceError(error.code, field);
    throw error;
  }
}

async function keepShots(wizardId: string, linkId: string, shots: ReferenceShot[], storage: MediaStorage): Promise<ReferenceShotKept[]> {
  for (const [index, shot] of shots.entries()) await storage.put(shotKey(wizardId, linkId, index), shot.bytes);
  return shots.map(({ view, mediaType }) => ({ view, mediaType }));
}

/** Whether one of the wizard's sites is marked as the Artist's own, to match. */
export async function hasOwnSite(db: Db, wizardId: string) {
  const [own] = await db
    .select({ id: siteWizardLinks.id })
    .from(siteWizardLinks)
    .where(and(eq(siteWizardLinks.wizardId, wizardId), eq(siteWizardLinks.ownSite, true)));
  return Boolean(own);
}

/** The field of a waiting site's own screenshots box: "shots-<link id>". */
export const waitingShotsField = (linkId: string) => `shots-${linkId}`;

/** Screenshots for a site Band CMS couldn't capture. One no longer waiting (already answered) is left as it is. */
export async function uploadWaitingShots(db: Db, actor: Actor, wizardId: string, linkId: string, files: File[], storage: MediaStorage = mediaStorage()) {
  const link = await waitingLink(db, actor, wizardId, linkId);
  if (!link) return;
  const shots = await screenshotsFor(files, waitingShotsField(link.id));
  if (shots.length === 0) throw new WorkspaceError("reference-screenshots-missing", waitingShotsField(link.id));
  await db.update(siteWizardLinks).set({ status: "uploaded", shots: await keepShots(wizardId, link.id, shots, storage) }).where(eq(siteWizardLinks.id, link.id));
  await saveAnswers(db, wizardId, {});
}

/** Carry on without a site Band CMS couldn't capture. */
export async function leaveOutWaitingLink(db: Db, actor: Actor, wizardId: string, linkId: string) {
  const link = await waitingLink(db, actor, wizardId, linkId);
  if (!link) return;
  await db.update(siteWizardLinks).set({ status: "left-out" }).where(eq(siteWizardLinks.id, link.id));
  await saveAnswers(db, wizardId, {});
}

async function waitingLink(db: Db, actor: Actor, wizardId: string, linkId: string) {
  await requireWizard(db, actor, wizardId);
  if (!isUuid(linkId)) return null;
  const [link] = await db
    .select({ id: siteWizardLinks.id })
    .from(siteWizardLinks)
    .where(and(eq(siteWizardLinks.id, linkId), eq(siteWizardLinks.wizardId, wizardId), eq(siteWizardLinks.status, "waiting")));
  return link ?? null;
}

export async function removeWizardLink(db: Db, actor: Actor, wizardId: string, linkId: string, storage: MediaStorage = mediaStorage()) {
  await requireWizard(db, actor, wizardId);
  if (!isUuid(linkId)) return;
  const removed = await db.delete(siteWizardLinks).where(and(eq(siteWizardLinks.id, linkId), eq(siteWizardLinks.wizardId, wizardId))).returning({ id: siteWizardLinks.id });
  if (!removed.length) return;
  await storage.deleteFolder(`${wizardId}/${removed[0].id}`);
  await saveAnswers(db, wizardId, {});
}

/** What the wizard's screens show of its inspiration. */
export async function wizardInspiration(db: Db, wizardId: string) {
  const images = await db
    .select({ id: siteWizardImages.id, filename: siteWizardImages.filename, note: siteWizardImages.note, tags: siteWizardImages.tags })
    .from(siteWizardImages)
    .where(eq(siteWizardImages.wizardId, wizardId))
    .orderBy(asc(siteWizardImages.createdAt));
  const links = await db
    .select({ id: siteWizardLinks.id, url: siteWizardLinks.url, note: siteWizardLinks.note, tags: siteWizardLinks.tags, status: siteWizardLinks.status, ownSite: siteWizardLinks.ownSite })
    .from(siteWizardLinks)
    .where(eq(siteWizardLinks.wizardId, wizardId))
    .orderBy(asc(siteWizardLinks.createdAt));
  return { images, links };
}

/**
 * The wizard's inspiration as the model is given it: every image, and every
 * link with screenshots (one waiting or left out is not sent), each with its
 * note and tags, numbered in order.
 */
export async function wizardInspirationForModel(db: Db, wizardId: string, storage: MediaStorage = mediaStorage()): Promise<{ images: BriefImage[]; references: ReferenceSite[] }> {
  const imageRows = await db.select().from(siteWizardImages).where(eq(siteWizardImages.wizardId, wizardId)).orderBy(asc(siteWizardImages.createdAt));
  const images = (
    await Promise.all(
      imageRows.map(async (row) => {
        const bytes = await storage.get(imageKey(wizardId, row.id));
        // Its type was judged by its bytes when it was added.
        const mediaType = row.contentType as BriefImage["mediaType"];
        return bytes ? { name: row.filename, note: row.note, tags: row.tags, mediaType, base64: Buffer.from(bytes).toString("base64"), mediaId: null } : null;
      }),
    )
  )
    .filter((image) => image !== null)
    .map((image, index) => ({ number: index + 1, ...image }));
  const linkRows = await db.select().from(siteWizardLinks).where(eq(siteWizardLinks.wizardId, wizardId)).orderBy(asc(siteWizardLinks.createdAt));
  const references = (
    await Promise.all(
      linkRows.map(async (row) => {
        const shots = await Promise.all(
          row.shots.map(async (shot, i) => {
            const bytes = await storage.get(shotKey(wizardId, row.id, i));
            return bytes ? { view: shot.view, mediaType: shot.mediaType, base64: Buffer.from(bytes).toString("base64") } : null;
          }),
        );
        const found = shots.filter((shot) => shot !== null);
        return found.length > 0 ? { url: row.url, note: row.note, tags: row.tags, ownSite: row.ownSite, shots: found } : null;
      }),
    )
  )
    .filter((site) => site !== null)
    // Numbered as sent: sites waiting for screenshots or left out are not.
    .map((site, index) => ({ number: index + 1, ...site }));
  return { images, references };
}
