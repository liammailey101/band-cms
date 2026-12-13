import { spawn } from "node:child_process";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { log } from "../observability/log";

/**
 * Web-friendly copies of uploaded audio (#184). WAV and FLAC originals are
 * large (a 4-minute WAV is about 40 MB) and FLAC does not play everywhere,
 * so Sites play an MP3 copy made at upload; the original is kept for
 * downloads and the Artist export. MP3 and M4A uploads play as they are.
 */

/** Turns audio bytes into MP3 bytes; throws when it cannot. */
export type AudioEncoder = (bytes: Uint8Array) => Promise<Uint8Array>;

/** The audio uploads Sites play from a copy. */
export function needsWebCopy(contentType: string) {
  return contentType === "audio/wav" || contentType === "audio/flac";
}

/** The copy's file name in storage and in Site addresses. */
export const WEB_COPY_FILE = "web.mp3";

/** 192 kbit/s stereo MP3: near enough to the original for listening on a Site, about a seventh of a WAV's size. */
const BITRATE = "192k";
const TIMEOUT_MS = 120_000;

/** The ffmpeg program: FFMPEG_PATH where set, else the copy the ffmpeg-static package installs. */
async function ffmpegPath() {
  if (process.env.FFMPEG_PATH) return process.env.FFMPEG_PATH;
  const { default: bundled } = (await import("ffmpeg-static")) as { default: string | null };
  if (!bundled) throw new Error("No ffmpeg for this platform: set FFMPEG_PATH");
  return bundled;
}

/** Encodes with ffmpeg, through temporary files (WAV headers are read best from a file that can be sought). */
export const ffmpegEncoder: AudioEncoder = async (bytes) => {
  const folder = await mkdtemp(path.join(tmpdir(), "bc-audio-"));
  try {
    const input = path.join(folder, "in");
    const output = path.join(folder, "out.mp3");
    await writeFile(input, bytes);
    const program = await ffmpegPath();
    await new Promise<void>((resolve, reject) => {
      const child = spawn(program, ["-hide_banner", "-loglevel", "error", "-nostdin", "-i", input, "-vn", "-map_metadata", "-1", "-c:a", "libmp3lame", "-b:a", BITRATE, "-f", "mp3", output], {
        stdio: ["ignore", "ignore", "pipe"],
        timeout: TIMEOUT_MS,
      });
      let errors = "";
      child.stderr.on("data", (chunk: Buffer) => {
        errors = (errors + chunk.toString()).slice(-2000);
      });
      child.on("error", reject);
      child.on("close", (code) => (code === 0 ? resolve() : reject(new Error(`ffmpeg exited with ${code}: ${errors.trim()}`))));
    });
    return new Uint8Array(await readFile(output));
  } finally {
    await rm(folder, { recursive: true, force: true });
  }
};

/**
 * The web copy of an audio upload, or null when it needs none or none could
 * be made. A failed copy does not refuse the upload: Sites then play the
 * original, which every current browser can, only larger.
 */
export async function makeWebCopy(contentType: string, bytes: Uint8Array, encoder: AudioEncoder = ffmpegEncoder, context: Record<string, unknown> = {}) {
  if (!needsWebCopy(contentType)) return null;
  const started = Date.now();
  try {
    const copy = await encoder(bytes);
    log.info("media.audio_copy.made", { ...context, size: bytes.length, copySize: copy.length, durationMs: Date.now() - started });
    return copy;
  } catch (error) {
    log.warn("media.audio_copy.failed", { ...context, error: error instanceof Error ? error.message : String(error) });
    return null;
  }
}
