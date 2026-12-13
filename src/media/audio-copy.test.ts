import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import { resolveMedia } from "../components/media";
import { ffmpegEncoder, needsWebCopy, type AudioEncoder } from "./audio-copy";
import { inspectUpload } from "./inspect";
import { readMediaFile, replaceMediaFile, uploadMedia } from "./media";
import { diskStorage, type MediaStorage } from "./storage";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;

beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-audio-")));
});

/** A real WAV: `seconds` of a 440 Hz tone, 16-bit mono at 8 kHz. */
function wav(seconds = 0.5): Uint8Array<ArrayBuffer> {
  const rate = 8000;
  const samples = Math.round(rate * seconds);
  const bytes = new Uint8Array(44 + samples * 2);
  const view = new DataView(bytes.buffer);
  const ascii = (at: number, text: string) => [...text].forEach((c, i) => view.setUint8(at + i, c.charCodeAt(0)));
  ascii(0, "RIFF");
  view.setUint32(4, 36 + samples * 2, true);
  ascii(8, "WAVEfmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, 1, true);
  view.setUint32(24, rate, true);
  view.setUint32(28, rate * 2, true);
  view.setUint16(32, 2, true);
  view.setUint16(34, 16, true);
  ascii(36, "data");
  view.setUint32(40, samples * 2, true);
  for (let i = 0; i < samples; i++) view.setInt16(44 + i * 2, Math.round(Math.sin((2 * Math.PI * 440 * i) / rate) * 8000), true);
  return bytes;
}

const file = (bytes: Uint8Array<ArrayBuffer>, name: string) => new File([bytes], name);
const mp3 = () => file(new TextEncoder().encode("ID3\x04\x00 not really an mp3"), "kicks.mp3");

async function givenEditor() {
  const workspace = await givenWorkspace(db);
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
  return { editor, artist };
}

describe("web copies of WAV and FLAC audio", () => {
  it("are made only for WAV and FLAC", () => {
    expect(["audio/wav", "audio/flac", "audio/mpeg", "audio/mp4"].map(needsWebCopy)).toEqual([true, true, false, false]);
  });

  it("are stored at upload and served to Sites in place of the original, which stays for downloads", async () => {
    const { editor, artist } = await givenEditor();
    const seen: number[] = [];
    const encoder: AudioEncoder = async (bytes) => {
      seen.push(bytes.length);
      return new TextEncoder().encode("ID3 the copy");
    };
    const original = wav();
    const item = await uploadMedia(db, editor, artist.id, file(original, "Teenage Kicks.wav"), { storage, audioEncoder: encoder });

    expect(item).toMatchObject({ kind: "audio", contentType: "audio/wav", webCopy: true });
    expect(seen).toEqual([original.length]);
    const copy = await readMediaFile(db, artist.id, item.id, "web.mp3", { storage });
    expect(copy && { type: copy.contentType, text: new TextDecoder().decode(copy.bytes) }).toEqual({ type: "audio/mpeg", text: "ID3 the copy" });
    expect((await readMediaFile(db, artist.id, item.id, "original", { storage }))?.bytes).toEqual(original);
    expect(resolveMedia(item).src).toBe(`/_media/${item.id}/web.mp3`);

    // An MP3 needs no copy, and replacing the WAV with one stops serving the copy.
    const replaced = await replaceMediaFile(db, editor, artist.id, item.id, mp3(), { storage, audioEncoder: encoder });
    expect(replaced.webCopy).toBe(false);
    expect(seen).toHaveLength(1);
    expect(await readMediaFile(db, artist.id, item.id, "web.mp3", { storage })).toBeNull();
    expect(resolveMedia(replaced).src).toBe(`/_media/${item.id}/original?v=2`);
  });

  it("do not refuse the upload when the copy can't be made: Sites play the original", async () => {
    const { editor, artist } = await givenEditor();
    const item = await uploadMedia(db, editor, artist.id, file(wav(), "kicks.wav"), {
      storage,
      audioEncoder: async () => {
        throw new Error("no ffmpeg");
      },
    });
    expect(item.webCopy).toBe(false);
    expect(resolveMedia(item).src).toBe(`/_media/${item.id}/original`);
  });

  it("are real MP3s when made with ffmpeg", async () => {
    const copy = await ffmpegEncoder(wav(1));
    expect(await inspectUpload(copy)).toMatchObject({ ok: true, kind: "audio", contentType: "audio/mpeg" });
    // A second of 192 kbit/s audio.
    expect(copy.length).toBeGreaterThan(10_000);
  });
});
