import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/** Every `<img ...>` tag written in the Site Components' source, with where it is. */
function imageTags() {
  const dir = join(__dirname);
  return readdirSync(dir)
    .filter((file) => file.endsWith(".tsx") && !file.endsWith(".test.tsx"))
    .flatMap((file) => [...readFileSync(join(dir, file), "utf8").matchAll(/<img\b[\s\S]*?\/>/g)].map((match) => ({ file, tag: match[0] })));
}

/**
 * Pictures loaded at once, and why (#151): at the top of the Page they are on, or shown only when
 * the visitor opens them.
 */
const LOADED_AT_ONCE: { file: string; has: string }[] = [
  { file: "media-blocks.tsx", has: "c-hero-banner__image" },
  { file: "media-blocks.tsx", has: "c-hero-banner__tear" },
  { file: "site-chrome.tsx", has: "c-header__logo" },
  // A Release's artwork and a News post's cover head their own Pages.
  { file: "releases.tsx", has: "sizes={ARTWORK_SIZES[width]}" },
  { file: "news.tsx", has: "sizes={COVER_SIZES[width]}" },
  // The photo the visitor just opened in the lightbox.
  { file: "gallery-lightbox.tsx", has: 'sizes="100vw"' },
];

describe("Site images (#151)", () => {
  const tags = imageTags();

  it("finds the images", () => {
    expect(tags.length).toBeGreaterThan(15);
  });

  it("gives every image its size, so nothing shifts while it loads", () => {
    expect(tags.filter(({ tag }) => !/\bwidth=/.test(tag) || !/\bheight=/.test(tag))).toEqual([]);
  });

  it("leaves every image that may be below the first screen until it is scrolled near", () => {
    const eager = tags.filter(({ tag }) => !/\bloading=/.test(tag));
    const unexplained = eager.filter(({ file, tag }) => !LOADED_AT_ONCE.some((known) => known.file === file && tag.includes(known.has)));
    expect(unexplained).toEqual([]);
  });
});
