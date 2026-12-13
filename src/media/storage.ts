import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { WEB_COPY_FILE } from "./web-copy";

/**
 * Where media bytes live. Release 1 runs locally, so the only driver is a
 * folder on disk (`MEDIA_DIR`, default `.media`); a cloud object store
 * replaces it when hosting is set up (ADR 0003), behind this same interface.
 */
export type MediaStorage = {
  put(key: string, bytes: Uint8Array): Promise<void>;
  /** The bytes, or null if there is nothing at the key. */
  get(key: string): Promise<Uint8Array | null>;
  /** Delete everything under a key prefix, such as one media item's folder. */
  deleteFolder(prefix: string): Promise<void>;
};

/** Keys are made of ids and our own file names only; anything else is a bug, not a path to follow. */
const SAFE_KEY = /^[0-9a-f-]{36}(\/[0-9a-f-]{36}(\/[a-z0-9.]+)?)?$/;

function checkKey(key: string) {
  if (!SAFE_KEY.test(key)) throw new Error(`Unsafe media storage key: ${key}`);
  return key;
}

export function diskStorage(root: string): MediaStorage {
  const full = (key: string) => path.join(root, checkKey(key));
  return {
    async put(key, bytes) {
      await mkdir(path.dirname(full(key)), { recursive: true });
      await writeFile(full(key), bytes);
    },
    async get(key) {
      try {
        return new Uint8Array(await readFile(full(key)));
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code === "ENOENT") return null;
        throw error;
      }
    },
    async deleteFolder(prefix) {
      await rm(full(prefix), { recursive: true, force: true });
    },
  };
}

let configured: MediaStorage | null = null;

/** The media storage this server uses. */
export function mediaStorage(): MediaStorage {
  // Not part of the build: media lives outside the app, wherever MEDIA_DIR says.
  configured ??= diskStorage(path.resolve(/*turbopackIgnore: true*/ process.env.MEDIA_DIR ?? ".media"));
  return configured;
}

/** Storage keys of one media item's files. */
export const mediaKeys = {
  folder: (artistId: string, mediaId: string) => `${artistId}/${mediaId}`,
  original: (artistId: string, mediaId: string) => `${artistId}/${mediaId}/original`,
  variant: (artistId: string, mediaId: string, width: number) => `${artistId}/${mediaId}/w${width}.webp`,
  /** The MP3 copy of a WAV or FLAC (src/media/audio-copy.ts). */
  webCopy: (artistId: string, mediaId: string) => `${artistId}/${mediaId}/${WEB_COPY_FILE}`,
  /** An image as a JPEG for social networks, made on first request (src/media/media.ts). */
  socialJpeg: (artistId: string, mediaId: string) => `${artistId}/${mediaId}/social.jpg`,
  /** A Social feed post's copied image (src/social/feed.ts), under the post's own id. */
  feedImage: (artistId: string, feedPostId: string) => `${artistId}/${feedPostId}/feed.webp`,
};
