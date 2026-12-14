import { randomUUID } from "node:crypto";
import { asc, eq, inArray } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { designBriefImages } from "../db/schema";
import { uploadMedia } from "../media/media";
import { mediaStorage, type MediaStorage } from "../media/storage";
import type { BriefImage } from "./design-model";

/**
 * Images in a Design brief (#208): each with the Designer's note on what to
 * take from it. They are inspiration only, kept privately with the Design
 * session and never served to visitors, unless ticked "use on the Site":
 * then a copy also goes into the Artist's media library (alt text needed
 * before publishing, as for any media), and only those may be placed.
 */

export const BRIEF_IMAGES_MAX = 4;
export const BRIEF_IMAGE_MAX_BYTES = 5 * 1024 * 1024;
export const BRIEF_NOTE_MAX_LENGTH = 500;
/** Pictures the model can look at. */
const IMAGE_TYPES: readonly BriefImage["mediaType"][] = ["image/png", "image/jpeg", "image/webp", "image/gif"];

/** An image as it came from the brief form. */
export type SentBriefImage = { file: File; note: string; useOnSite: boolean };

/** Where a brief image's bytes are kept: with its session, apart from the media library. */
const briefImageKey = (sessionId: string, imageId: string) => `${sessionId}/${imageId}/brief`;

/** The images given (empty slots left out), refused if there are too many, too big, not pictures, or with too long a note. */
export function checkBriefImages(sent: SentBriefImage[]) {
  const given = sent.filter((image) => image.file.size > 0);
  if (given.length > BRIEF_IMAGES_MAX) throw new WorkspaceError("brief-images-too-many", "images");
  for (const image of given) {
    if (!IMAGE_TYPES.some((type) => type === image.file.type)) throw new WorkspaceError("brief-image-unsupported", "images");
    if (image.file.size > BRIEF_IMAGE_MAX_BYTES) throw new WorkspaceError("brief-image-too-big", "images");
    if (image.note.trim().length > BRIEF_NOTE_MAX_LENGTH) throw new WorkspaceError("brief-note-too-long", "images");
  }
  return given;
}

/** Keep a session's brief images, copying those ticked "use on the Site" into the Artist's media library. */
export async function storeBriefImages(db: Db, actor: Actor, artistId: string, sessionId: string, images: SentBriefImage[], storage: MediaStorage = mediaStorage()) {
  for (const [index, image] of images.entries()) {
    const id = randomUUID();
    await storage.put(briefImageKey(sessionId, id), new Uint8Array(await image.file.arrayBuffer()));
    const item = image.useOnSite ? await uploadMedia(db, actor, artistId, image.file, { storage }) : null;
    await db.insert(designBriefImages).values({
      id,
      sessionId,
      number: index + 1,
      filename: image.file.name.slice(0, 200) || "image",
      contentType: image.file.type,
      size: image.file.size,
      note: image.note.trim(),
      mediaId: item?.id ?? null,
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
      return { number: row.number, name: row.filename, note: row.note, mediaType, base64: Buffer.from(bytes).toString("base64"), mediaId: row.mediaId };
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
