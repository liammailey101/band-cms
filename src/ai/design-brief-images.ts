import { randomUUID } from "node:crypto";
import { asc, eq, inArray } from "drizzle-orm";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { designBriefImages } from "../db/schema";
import { inspectUpload } from "../media/inspect";
import { mediaStorage, type MediaStorage } from "../media/storage";
import type { BriefImage } from "./design-model";

/**
 * Images in a Design brief (#208): each with the Designer's note on what to
 * take from it. They are inspiration only (ADR 0014, #293), kept privately
 * with the Design session and never served to visitors or placed on the Site.
 * (Rows from before #293 may still carry a media id from the old "use on the
 * Site" tick; the image stays in the media library, as any upload would.)
 */

export const BRIEF_IMAGES_MAX = 4;
export const BRIEF_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const BRIEF_NOTE_MAX_LENGTH = 500;
/** Pictures the model can look at. */
const IMAGE_TYPES: readonly BriefImage["mediaType"][] = ["image/png", "image/jpeg", "image/webp", "image/gif"];

/** The kind of picture these bytes are, if the model can look at it (judged by the bytes, as the media library judges them). */
export async function pictureTypeOf(bytes: Uint8Array): Promise<BriefImage["mediaType"] | undefined> {
  const inspected = await inspectUpload(bytes);
  return inspected.ok && inspected.kind === "image" ? IMAGE_TYPES.find((type) => type === inspected.contentType) : undefined;
}

/** An image as it came from the brief form. */
export type SentBriefImage = { file: File; note: string };

/** A brief image checked by its bytes, ready to keep. */
export type CheckedBriefImage = SentBriefImage & { bytes: Uint8Array; mediaType: BriefImage["mediaType"] };

/** Where a brief image's bytes are kept: with its session, apart from the media library. */
const briefImageKey = (sessionId: string, imageId: string) => `${sessionId}/${imageId}/brief`;

/**
 * The images given (empty slots left out), refused if there are too many,
 * too big, not pictures the model reads (judged by their bytes, as the media
 * library judges them), or with too long a note. Sizes are checked before
 * any file is read.
 */
export async function checkBriefImages(sent: SentBriefImage[]): Promise<CheckedBriefImage[]> {
  const given = sent.filter((image) => image.file.size > 0);
  if (given.length > BRIEF_IMAGES_MAX) throw new WorkspaceError("brief-images-too-many", "images");
  for (const image of given) {
    if (image.file.size > BRIEF_IMAGE_MAX_BYTES) throw new WorkspaceError("brief-image-too-big", "images");
    if (image.note.trim().length > BRIEF_NOTE_MAX_LENGTH) throw new WorkspaceError("brief-note-too-long", "images");
  }
  return Promise.all(
    given.map(async (image) => {
      const bytes = new Uint8Array(await image.file.arrayBuffer());
      const mediaType = await pictureTypeOf(bytes);
      if (!mediaType) throw new WorkspaceError("brief-image-unsupported", "images");
      return { ...image, bytes, mediaType };
    }),
  );
}

/** Keep a session's brief images, with the session only. */
export async function storeBriefImages(db: Db, sessionId: string, images: CheckedBriefImage[], storage: MediaStorage = mediaStorage()) {
  for (const [index, image] of images.entries()) {
    const id = randomUUID();
    await storage.put(briefImageKey(sessionId, id), image.bytes);
    await db.insert(designBriefImages).values({
      id,
      sessionId,
      number: index + 1,
      filename: image.file.name.slice(0, 200) || "image",
      contentType: image.mediaType,
      size: image.file.size,
      note: image.note.trim(),
    });
  }
}

/** A session's brief images for the model: the pictures, the notes, and which may be placed (by media id). */
export async function briefImagesOf(db: Db, sessionId: string, storage: MediaStorage = mediaStorage()): Promise<BriefImage[]> {
  const rows = await db.select().from(designBriefImages).where(eq(designBriefImages.sessionId, sessionId)).orderBy(asc(designBriefImages.number));
  const images = await Promise.all(
    rows.map(async (row) => {
      const bytes = await storage.get(briefImageKey(sessionId, row.id));
      const mediaType = IMAGE_TYPES.find((type) => type === row.contentType);
      if (!bytes || !mediaType) return null;
      return { number: row.number, name: row.filename, note: row.note, tags: [], mediaType, base64: Buffer.from(bytes).toString("base64"), mediaId: row.mediaId };
    }),
  );
  return images.filter((image) => image !== null);
}

export type BriefImageSummary = { sessionId: string; number: number; filename: string; note: string; mediaId: string | null };

/** These sessions' brief images, as their screen lists them. */
export async function briefImageSummaries(db: Db, sessionIds: string[]): Promise<BriefImageSummary[]> {
  if (sessionIds.length === 0) return [];
  return db
    .select({ sessionId: designBriefImages.sessionId, number: designBriefImages.number, filename: designBriefImages.filename, note: designBriefImages.note, mediaId: designBriefImages.mediaId })
    .from(designBriefImages)
    .where(inArray(designBriefImages.sessionId, sessionIds))
    .orderBy(asc(designBriefImages.number));
}
