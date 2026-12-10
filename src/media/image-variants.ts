import sharp from "sharp";
import { mediaKeys, type MediaStorage } from "./storage";

/** Widths images are resized to, as well as their own width when smaller than the largest. */
export const MEDIA_VARIANT_WIDTHS = [320, 640, 1024, 1600, 2400] as const;
const MAX_VARIANT_WIDTH = MEDIA_VARIANT_WIDTHS[MEDIA_VARIANT_WIDTHS.length - 1];

/** The widths an image of this width is stored at: every standard width below it, and its own up to the largest. */
export function imageVariantWidths(width: number): number[] {
  return [...MEDIA_VARIANT_WIDTHS.filter((w) => w < width), ...(width <= MAX_VARIANT_WIDTH ? [width] : [])];
}

/**
 * Store an image's resized WebP copies under `<artistId>/<id>/w<width>.webp`
 * and return their widths. EXIF orientation is applied, and the copies keep
 * no metadata (EXIF, GPS). Throws `unreadable` when the image can't be resized.
 */
export async function storeImageVariants(storage: MediaStorage, artistId: string, id: string, bytes: Uint8Array, width: number, unreadable: () => Error) {
  const variants = imageVariantWidths(width);
  for (const variant of variants) {
    // rotate() applies the EXIF orientation; WebP output keeps no metadata (EXIF, GPS) unless asked.
    const resized = await sharp(bytes)
      .rotate()
      .resize({ width: variant, withoutEnlargement: true })
      .webp({ quality: 80 })
      .toBuffer()
      .catch(() => {
        throw unreadable();
      });
    await storage.put(mediaKeys.variant(artistId, id, variant), new Uint8Array(resized));
  }
  return variants;
}
