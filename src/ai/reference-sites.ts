import { randomUUID } from "node:crypto";
import { and, asc, eq, inArray } from "drizzle-orm";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { designReferenceSites, type ReferenceShotKept } from "../db/schema";
import { mediaStorage, type MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import { BRIEF_IMAGE_MAX_BYTES, BRIEF_NOTE_MAX_LENGTH, pictureTypeOf } from "./design-brief-images";
import type { ReferenceSite } from "./design-model";
import { webAddressOf } from "./public-address";
import type { ReferenceShot, SiteCapture } from "./site-capture";

/**
 * Reference sites in a Design brief (#209): a Site the Designer likes, by its
 * address, with a note on what to take from it. Band CMS screenshots it at
 * desktop and phone widths; where it can't (many sites turn automated visits
 * away), the Designer uploads screenshots instead, or carries on without it.
 * Only the screenshots reach the model, for inspiration: nothing is copied.
 */

export const REFERENCE_SITES_MAX = 3;
export const REFERENCE_SHOTS_MAX = 2;
const REFERENCE_URL_MAX_LENGTH = 2000;

/** A reference site as it came from the brief form: the address, the note, and any screenshots the Designer chose. */
export type SentReferenceSite = { url: string; note: string; screenshots: File[] };

/** A reference site that passed the checks: its screenshots read, if the Designer gave any. */
export type CheckedReferenceSite = { url: URL; note: string; uploaded: ReferenceShot[] };

/** A reference site as its session's screen lists it. */
export type ReferenceSiteSummary = { sessionId: string; number: number; url: string; note: string; status: (typeof designReferenceSites.$inferSelect)["status"] };

const shotKey = (sessionId: string, referenceId: string, index: number) => `${sessionId}/${referenceId}/shot${index}`;

/** The reference sites given (empty slots left out), refused if there are too many, with an address Band CMS won't open, or with screenshots it can't use. */
export async function checkReferenceSites(sent: SentReferenceSite[]): Promise<CheckedReferenceSite[]> {
  const given = sent.filter((reference) => reference.url.trim() || reference.note.trim() || reference.screenshots.some((file) => file.size > 0));
  if (given.length > REFERENCE_SITES_MAX) throw new WorkspaceError("reference-sites-too-many", "references");
  return Promise.all(
    given.map(async (reference) => {
      const url = reference.url.trim().length <= REFERENCE_URL_MAX_LENGTH ? webAddressOf(reference.url) : null;
      if (!url) throw new WorkspaceError("reference-url-invalid", "references");
      if (reference.note.trim().length > BRIEF_NOTE_MAX_LENGTH) throw new WorkspaceError("reference-note-too-long", "references");
      return { url, note: reference.note.trim(), uploaded: await checkScreenshots(reference.screenshots) };
    }),
  );
}

/** Screenshots the Designer uploaded for a reference site, read and checked by their bytes. */
export async function checkScreenshots(files: File[]): Promise<ReferenceShot[]> {
  const given = files.filter((file) => file.size > 0);
  if (given.length > REFERENCE_SHOTS_MAX) throw new WorkspaceError("reference-screenshots-too-many", "references");
  if (given.some((file) => file.size > BRIEF_IMAGE_MAX_BYTES)) throw new WorkspaceError("reference-screenshot-unsupported", "references");
  return Promise.all(
    given.map(async (file) => {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const mediaType = await pictureTypeOf(bytes);
      if (!mediaType) throw new WorkspaceError("reference-screenshot-unsupported", "references");
      return { view: "upload" as const, mediaType, bytes };
    }),
  );
}

/**
 * Keep a session's reference sites, screenshotting those the Designer gave no
 * screenshots for (all at once). Returns how many could not be captured: they
 * wait for the Designer's screenshots before directions are offered.
 */
export async function storeReferenceSites(db: Db, sessionId: string, references: CheckedReferenceSite[], capture: SiteCapture, storage: MediaStorage = mediaStorage()) {
  const captured = await Promise.all(
    references.map(async (reference) => {
      if (reference.uploaded.length > 0) return { status: "uploaded" as const, shots: reference.uploaded };
      const result = await capture.capture(reference.url);
      if (result.ok) return { status: "captured" as const, shots: result.shots };
      log.info("design.reference_capture_failed", { designSessionId: sessionId, host: reference.url.hostname, reason: result.reason });
      return { status: "waiting" as const, shots: [] };
    }),
  );
  for (const [index, reference] of references.entries()) {
    const id = randomUUID();
    const shots = await keepShots(sessionId, id, captured[index].shots, storage);
    await db.insert(designReferenceSites).values({ id, sessionId, number: index + 1, url: reference.url.href, note: reference.note, status: captured[index].status, shots });
  }
  return captured.filter((reference) => reference.status === "waiting").length;
}

async function keepShots(sessionId: string, referenceId: string, shots: ReferenceShot[], storage: MediaStorage): Promise<ReferenceShotKept[]> {
  for (const [index, shot] of shots.entries()) await storage.put(shotKey(sessionId, referenceId, index), shot.bytes);
  return shots.map(({ view, mediaType }) => ({ view, mediaType }));
}

/**
 * The Designer's answer for a reference site Band CMS couldn't capture:
 * screenshots of it, or carry on without it. Returns how many still wait.
 */
export async function answerWaitingReference(db: Db, sessionId: string, number: number, answer: { screenshots: ReferenceShot[] } | "leave-out", storage: MediaStorage = mediaStorage()) {
  const [reference] = await db
    .select()
    .from(designReferenceSites)
    .where(and(eq(designReferenceSites.sessionId, sessionId), eq(designReferenceSites.number, number), eq(designReferenceSites.status, "waiting")));
  if (!reference) throw new WorkspaceError("reference-not-waiting");
  if (answer === "leave-out") {
    await db.update(designReferenceSites).set({ status: "left-out" }).where(eq(designReferenceSites.id, reference.id));
  } else {
    if (answer.screenshots.length === 0) throw new WorkspaceError("reference-screenshots-missing", `reference${number}`);
    const shots = await keepShots(sessionId, reference.id, answer.screenshots, storage);
    // Only the first answer counts, should the Designer send two at once.
    const kept = await db
      .update(designReferenceSites)
      .set({ status: "uploaded", shots })
      .where(and(eq(designReferenceSites.id, reference.id), eq(designReferenceSites.status, "waiting")))
      .returning({ id: designReferenceSites.id });
    if (kept.length === 0) throw new WorkspaceError("reference-not-waiting");
  }
  const left = await db
    .select({ id: designReferenceSites.id })
    .from(designReferenceSites)
    .where(and(eq(designReferenceSites.sessionId, sessionId), eq(designReferenceSites.status, "waiting")));
  return left.length;
}

/** A session's reference sites for the model: the addresses, the notes and the screenshots (those left out are not sent). */
export async function referenceSitesOf(db: Db, sessionId: string, storage: MediaStorage = mediaStorage()): Promise<ReferenceSite[]> {
  const rows = await db.select().from(designReferenceSites).where(eq(designReferenceSites.sessionId, sessionId)).orderBy(asc(designReferenceSites.number));
  const sites = await Promise.all(
    rows.map(async (row) => {
      const shots = await Promise.all(
        row.shots.map(async (shot, index) => {
          const bytes = await storage.get(shotKey(sessionId, row.id, index));
          return bytes ? { view: shot.view, mediaType: shot.mediaType, base64: Buffer.from(bytes).toString("base64") } : null;
        }),
      );
      const found = shots.filter((shot) => shot !== null);
      return found.length > 0 ? { number: row.number, url: row.url, note: row.note, shots: found } : null;
    }),
  );
  return sites.filter((site) => site !== null);
}

/** These sessions' reference sites, as their screen lists them. */
export async function referenceSiteSummaries(db: Db, sessionIds: string[]): Promise<ReferenceSiteSummary[]> {
  if (sessionIds.length === 0) return [];
  return db
    .select({ sessionId: designReferenceSites.sessionId, number: designReferenceSites.number, url: designReferenceSites.url, note: designReferenceSites.note, status: designReferenceSites.status })
    .from(designReferenceSites)
    .where(inArray(designReferenceSites.sessionId, sessionIds))
    .orderBy(asc(designReferenceSites.number));
}
