import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { inspectUpload } from "./inspect";

const png = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "#336699" } }).png().toBuffer();

describe("inspecting an upload", () => {
  it("recognises images by their bytes, with their size", async () => {
    expect(await inspectUpload(await png(40, 30))).toEqual({ ok: true, kind: "image", contentType: "image/png", width: 40, height: 30 });
    const jpeg = await sharp(await png(10, 20)).jpeg().toBuffer();
    expect(await inspectUpload(jpeg)).toMatchObject({ kind: "image", contentType: "image/jpeg" });
  });

  it("swaps width and height for photos turned on their side by EXIF", async () => {
    const rotated = await sharp(await png(40, 30)).jpeg().withMetadata({ orientation: 6 }).toBuffer();
    expect(await inspectUpload(rotated)).toMatchObject({ width: 30, height: 40 });
  });

  it("recognises PDFs, zips, video and audio", async () => {
    const bytes = (text: string) => new Uint8Array(Buffer.from(text, "latin1"));
    expect(await inspectUpload(bytes("%PDF-1.7 ..."))).toMatchObject({ kind: "file", contentType: "application/pdf" });
    expect(await inspectUpload(bytes("\x00\x00\x00\x18ftypmp42...."))).toMatchObject({ kind: "video", contentType: "video/mp4" });
    expect(await inspectUpload(bytes("ID3\x04\x00......"))).toMatchObject({ kind: "audio", contentType: "audio/mpeg" });
    expect(await inspectUpload(bytes("RIFF\x00\x00\x00\x00WAVEfmt "))).toMatchObject({ kind: "audio", contentType: "audio/wav" });
  });

  it("recognises WebVTT captions files, with or without a byte order mark", async () => {
    expect(await inspectUpload(Buffer.from("WEBVTT\n\n00:00.000 --> 00:01.000\nHello"))).toEqual({ ok: true, kind: "file", contentType: "text/vtt" });
    expect(await inspectUpload(Buffer.from("\uFEFFWEBVTT - captions\n"))).toMatchObject({ contentType: "text/vtt" });
    expect(await inspectUpload(Buffer.from("WEBVTT"))).toMatchObject({ contentType: "text/vtt" });
    expect(await inspectUpload(Buffer.from("WEBVTTX\n"))).toEqual({ ok: false, reason: "unsupported" });
  });

  it("refuses SVG, HTML and anything else it doesn't know", async () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="10" height="10"><script>alert(1)</script></svg>');
    expect(await inspectUpload(svg)).toEqual({ ok: false, reason: "unsupported" });
    expect(await inspectUpload(Buffer.from("<!doctype html><p>hi"))).toEqual({ ok: false, reason: "unsupported" });
    expect(await inspectUpload(Buffer.from("just text"))).toEqual({ ok: false, reason: "unsupported" });
  });
});
