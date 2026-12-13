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

/** Upload a short WAV (a quiet tone) to the Artist's media library; its media id. */
export async function uploadWav(cookie: string, artistPath: string, name: string) {
  const form = new FormData();
  form.append("file", new File([wav()], name, { type: "audio/wav" }));
  const uploaded = await send(adminHost, `${artistPath}/media/upload-one`, { method: "POST", multipart: form, cookie, headers: { accept: "application/json" } });
  if (uploaded.status !== 200) throw new Error(`Audio upload refused: ${uploaded.body}`);
  return (JSON.parse(uploaded.body) as { id: string }).id;
}

/** Two seconds of a quiet tone as a WAV, 16-bit mono at 8 kHz. */
export function wav() {
  const samples = 16000;
  const bytes = new Uint8Array(44 + samples * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, 8000, true);
  view.setUint32(28, 16000, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) view.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 440 * i) / 8000) * 2000), true);
  return bytes;
}
