import { isCurrentMediaVersion } from "../components/media";
import type { MediaItem } from "./media";

/** How long browsers may keep a public media file. */
const CACHE = {
  /** Asked for at its current version (src/components/media.ts mediaUrl): that address never shows anything else. */
  immutable: "public, max-age=31536000, immutable",
  /** An older address of a replaced file: it now shows the new one, so not for long. */
  olderVersion: "public, max-age=86400",
  private: "private, max-age=3600",
} as const;

/** Whether a request names the media file's current version (`?v=`; none means the first), so it may be kept for good (#151). */
export function asksForCurrentVersion(request: Request, item: Pick<MediaItem, "fileVersion">) {
  return isCurrentMediaVersion(new URL(request.url).searchParams.get("v"), item.fileVersion);
}

/**
 * The HTTP response for one stored media file. Public copies at the file's current version are kept
 * for a year: replacing the file gives it a new address (`?v=`). A deleted file is gone from the Site
 * at once (404, and no Page links to it), but a browser that already has it may keep its copy. Byte
 * ranges are honoured so video and audio can seek. Nothing served can run
 * script: types are fixed by our own inspection, browsers are told not to
 * guess, and files other than images, video, audio and PDF are downloads.
 */
export function mediaResponse(
  request: Request,
  file: { bytes: Uint8Array; contentType: string; item: MediaItem },
  options: { cache: keyof typeof CACHE },
) {
  const { bytes, contentType, item } = file;
  const inline = item.kind !== "file" || contentType === "application/pdf" || contentType === "text/vtt";
  const headers = new Headers({
    "content-type": contentType,
    "accept-ranges": "bytes",
    "cache-control": CACHE[options.cache],
    "x-content-type-options": "nosniff",
    "content-security-policy": "default-src 'none'; sandbox",
    "content-disposition": `${inline ? "inline" : "attachment"}; filename*=UTF-8''${encodeURIComponent(item.filename)}`,
  });

  const range = /^bytes=(\d*)-(\d*)$/.exec(request.headers.get("range") ?? "");
  if (range && (range[1] || range[2])) {
    const size = bytes.length;
    const start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    const end = range[1] && range[2] ? Math.min(Number(range[2]), size - 1) : size - 1;
    if (start >= size || start > end) {
      headers.set("content-range", `bytes */${size}`);
      return new Response(null, { status: 416, headers });
    }
    headers.set("content-range", `bytes ${start}-${end}/${size}`);
    headers.set("content-length", String(end - start + 1));
    return new Response(Buffer.from(bytes.subarray(start, end + 1)), { status: 206, headers });
  }
  headers.set("content-length", String(bytes.length));
  return new Response(Buffer.from(bytes), { status: 200, headers });
}

/**
 * The HTTP response for one resized WebP copy of an image that isn't a media
 * library item, such as a Fan story photo. `revalidate`: browsers check back
 * every time, for images that can be taken down at any moment.
 */
export function imageResponse(bytes: Uint8Array, options: { cache: "public" | "revalidate" }) {
  return new Response(Buffer.from(bytes), {
    status: 200,
    headers: {
      "content-type": "image/webp",
      "content-length": String(bytes.length),
      "cache-control": options.cache === "public" ? "public, max-age=86400" : "private, no-cache",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
