import sharp from "sharp";
import type { MediaKind } from "../db/schema";

/**
 * What an uploaded file really is, judged by its bytes rather than its name
 * or the browser's word. Only the listed formats are accepted: SVG is not,
 * since it can carry script.
 */
export type Inspected =
  | { ok: true; kind: MediaKind; contentType: string; width?: number; height?: number }
  | { ok: false; reason: "unsupported" | "image-too-large" | "unreadable" };

const IMAGE_TYPES: Record<string, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  webp: "image/webp",
  gif: "image/gif",
  heif: "image/avif",
};

/** Images over this many pixels are refused: resizing them would take too much memory. */
export const MAX_IMAGE_PIXELS = 50_000_000;

export async function inspectUpload(bytes: Uint8Array): Promise<Inspected> {
  // Padded, so a file shorter than any signature is simply not recognised.
  const head = Buffer.alloc(16);
  head.set(bytes.subarray(0, 16));
  const ascii = (from: number, to: number) => head.subarray(from, to).toString("latin1");

  if (ascii(0, 5) === "%PDF-") return { ok: true, kind: "file", contentType: "application/pdf" };
  if (head[0] === 0x50 && head[1] === 0x4b && head[2] === 0x03 && head[3] === 0x04) {
    return { ok: true, kind: "file", contentType: "application/zip" };
  }
  // WebVTT captions for uploaded videos (WCAG 1.2.2): text, so recognised by its required first word.
  if (/^(?:\uFEFF)?WEBVTT(?:[ \t\r\n]|$)/.test(Buffer.from(bytes.subarray(0, 10)).toString("utf8"))) {
    return { ok: true, kind: "file", contentType: "text/vtt" };
  }
  if (head.readUInt32BE(0) === 0x1a45dfa3) return { ok: true, kind: "video", contentType: "video/webm" };
  if (ascii(0, 4) === "RIFF" && ascii(8, 12) === "WAVE") return { ok: true, kind: "audio", contentType: "audio/wav" };
  if (ascii(0, 4) === "fLaC") return { ok: true, kind: "audio", contentType: "audio/flac" };
  if (ascii(0, 3) === "ID3" || (head[0] === 0xff && (head[1] & 0xe0) === 0xe0 && (head[1] & 0x06) !== 0)) {
    return { ok: true, kind: "audio", contentType: "audio/mpeg" };
  }
  if (ascii(4, 8) === "ftyp") {
    const brand = ascii(8, 12);
    if (brand === "M4A ") return { ok: true, kind: "audio", contentType: "audio/mp4" };
    if (["isom", "iso2", "mp41", "mp42", "avc1", "M4V ", "dash"].includes(brand)) return { ok: true, kind: "video", contentType: "video/mp4" };
    if (brand === "qt  ") return { ok: true, kind: "video", contentType: "video/quicktime" };
    // Otherwise (avif and friends): let the image check below decide.
  }

  try {
    const meta = await sharp(bytes, { limitInputPixels: false }).metadata();
    // HEIF holds AVIF (AV1) or iPhone HEIC (HEVC); only AVIF can be read here.
    const heic = meta.format === "heif" && meta.compression !== "av1";
    const contentType = meta.format && !heic ? IMAGE_TYPES[meta.format] : undefined;
    if (!contentType || !meta.width || !meta.height) return { ok: false, reason: "unsupported" };
    if (meta.width * meta.height > MAX_IMAGE_PIXELS) return { ok: false, reason: "image-too-large" };
    // EXIF orientations 5 to 8 turn the picture on its side.
    const sideways = (meta.orientation ?? 1) >= 5;
    return {
      ok: true,
      kind: "image",
      contentType,
      width: sideways ? meta.height : meta.width,
      height: sideways ? meta.width : meta.height,
    };
  } catch {
    return { ok: false, reason: "unsupported" };
  }
}
