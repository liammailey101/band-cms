import sharp from "sharp";
import { send } from "./http";
import { adminHost } from "./outbox";

let made = 0;

/**
 * Upload a described, tagged photo to the Artist at `artistPath` (an admin path such as
 * /midnight-mango/artists/<id>): what Content needs before it is published (#121). Its media id.
 */
export async function uploadReadyPhoto(cookie: string, artistPath: string) {
  made += 1;
  const png = await sharp({ create: { width: 40, height: 30, channels: 3, background: { r: 30, g: 60, b: 90 + made } } }).png().toBuffer();
  const form = new FormData();
  form.append("file", new File([new Uint8Array(png)], `ready-${Date.now().toString(36)}-${made}.png`, { type: "image/png" }));
  form.append("tags", "live");
  form.append("altText", "The band on stage");
  const uploaded = await send(adminHost, `${artistPath}/media/upload-one`, { method: "POST", multipart: form, cookie, headers: { accept: "application/json" } });
  if (uploaded.status !== 200) throw new Error(`Photo upload refused: ${uploaded.body}`);
  return (JSON.parse(uploaded.body) as { id: string }).id;
}
