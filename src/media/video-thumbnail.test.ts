import sharp from "sharp";
import { describe, expect, it } from "vitest";
import { trimLetterbox, youtubeThumbnail } from "./video-thumbnail";

/** A 480×360 still: a picture `pictureHeight` tall, between black bars. */
async function letterboxed(pictureHeight: number, colour = "#cc3344") {
  const picture = await sharp({ create: { width: 480, height: pictureHeight, channels: 3, background: colour } }).png().toBuffer();
  return new Uint8Array(
    await sharp({ create: { width: 480, height: 360, channels: 3, background: "#000000" } })
      .composite([{ input: picture, top: (360 - pictureHeight) / 2, left: 0 }])
      .jpeg()
      .toBuffer(),
  );
}

const size = async (bytes: Uint8Array) => {
  const { width, height, format } = await sharp(bytes).metadata();
  return { width, height, format };
};

/** How red the middle of the top row is: high for the picture, near 0 for a bar. */
async function topRowRed(bytes: Uint8Array) {
  const { data } = await sharp(bytes).extract({ left: 200, top: 2, width: 1, height: 1 }).raw().toBuffer({ resolveWithObject: true });
  return data[0];
}

describe("trimLetterbox", () => {
  it("trims the black bars off a letterboxed still", async () => {
    const poster = await trimLetterbox(await letterboxed(200));
    expect(await size(poster)).toEqual({ width: 480, height: 270, format: "jpeg" });
    expect(await topRowRed(poster)).toBeGreaterThan(150);
  });

  it("cuts out the middle 16:9 when trimming would leave under half the picture", async () => {
    expect(await size(await trimLetterbox(await letterboxed(100)))).toEqual({ width: 480, height: 270, format: "jpeg" });
    expect(await size(await trimLetterbox(await letterboxed(360, "#000000")))).toEqual({ width: 480, height: 270, format: "jpeg" });
  });
});

describe("youtubeThumbnail", () => {
  it("fetches the video's hqdefault still and trims it", async () => {
    const still = await letterboxed(270);
    const asked: string[] = [];
    const bytes = await youtubeThumbnail("aaaaaaaaaaa", async (url) => {
      asked.push(url);
      return new Response(Buffer.from(still), { headers: { "content-type": "image/jpeg" } });
    });
    expect(asked).toEqual(["https://i.ytimg.com/vi/aaaaaaaaaaa/hqdefault.jpg"]);
    expect(await size(bytes!)).toEqual({ width: 480, height: 270, format: "jpeg" });
  });

  it("is null when YouTube has no still", async () => {
    expect(await youtubeThumbnail("aaaaaaaaaaa", async () => new Response("Not found", { status: 404 }))).toBeNull();
  });
});
