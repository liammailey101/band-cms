import sharp from "sharp";

/**
 * Poster images for YouTube videos a Site shows (the "Picked videos"
 * Component). YouTube's largest always-present still, hqdefault, is 4:3 and
 * letterboxes a 16:9 video with black bars; those are trimmed off, as the
 * old Undertones site did. Fetched by the Site, so visitors' browsers never
 * contact YouTube before they choose to play (no cookies, nothing to consent to).
 */

export type Fetcher = (url: string, init: { signal: AbortSignal }) => Promise<Response>;

/** A poster image: JPEG bytes, or null when YouTube has none for this video. */
export async function youtubeThumbnail(id: string, fetcher: Fetcher = fetch): Promise<Uint8Array | null> {
  const response = await fetcher(`https://i.ytimg.com/vi/${encodeURIComponent(id)}/hqdefault.jpg`, { signal: AbortSignal.timeout(5000) });
  if (!response.ok) return null;
  return trimLetterbox(new Uint8Array(await response.arrayBuffer()));
}

/** Every poster is 16:9, the shape the Component shows it in. */
const POSTER = { width: 480, height: 270 };

/**
 * The still without its black bars, as a 16:9 JPEG. Trimming that would
 * leave under half the picture (a dark scene, not bars) is not done; the
 * middle 16:9 is cut out instead. JPEG noise can leave a pixel or two of
 * bar, which the 16:9 crop takes off.
 */
export async function trimLetterbox(bytes: Uint8Array): Promise<Uint8Array> {
  const { width = 0, height = 0 } = await sharp(bytes).metadata();
  let picture: Uint8Array | Buffer = bytes;
  try {
    const { data, info } = await sharp(bytes).trim({ background: "#000000", threshold: 24 }).toBuffer({ resolveWithObject: true });
    if (info.width * info.height >= (width * height) / 2) picture = data;
  } catch {
    // sharp refuses to trim an image that is all background: keep it whole.
  }
  return new Uint8Array(await sharp(picture).resize({ ...POSTER, fit: "cover" }).jpeg({ quality: 82 }).toBuffer());
}
