import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ArtistHero, artistHeroComponent } from "./artist";
import type { MediaLookup, ResolvedMedia } from "./media";

const photo: ResolvedMedia = {
  id: "11111111-1111-4111-8111-111111111111",
  kind: "image",
  title: "Live",
  alt: "The band on stage",
  width: 1600,
  height: 900,
  src: "/_media/1/w1600.webp",
  srcSet: "/_media/1/w1600.webp 1600w",
  caption: "",
  credit: "",
  focus: null,
};
const clip: ResolvedMedia = { ...photo, id: "22222222-2222-4222-8222-222222222222", kind: "video", title: "Live clip", alt: "Live clip", src: "/_media/2/original", srcSet: "" };
const media: MediaLookup = (id) => [photo, clip].find((item) => item.id === id) ?? null;
const DEFAULTS = artistHeroComponent.defaults as Parameters<typeof ArtistHero>[0];
const data = { name: "The Undertones", shortBio: "Derry punk legends.", image: photo };

const render = (props: Partial<Parameters<typeof ArtistHero>[0]>) => renderToStaticMarkup(<ArtistHero {...DEFAULTS} media={media} data={data} {...props} />);

describe("the Artist hero", () => {
  it("keeps settings saved before the video and button existed", () => {
    expect(artistHeroComponent.schema.parse({ showName: true, showShortBio: false })).toEqual({ showName: true, showShortBio: false, video: "", buttonLabel: "", buttonLink: "" });
  });

  it("shows a button under the name when it has a label and an address", () => {
    const html = render({ buttonLabel: "Tour dates", buttonLink: "/gigs" });
    expect(html).toContain('<a href="/gigs" class="bc-button c-artist-hero__button">Tour dates</a>');
    expect(render({ buttonLabel: "Tour dates", buttonLink: "" })).not.toContain("c-artist-hero__button");
    expect(artistHeroComponent.schema.safeParse({ ...DEFAULTS, buttonLink: "javascript:alert(1)" }).success).toBe(false);
  });

  it("serves only the still picture with a video chosen: the video and its Pause button come with the script", () => {
    const html = render({ video: clip.id });
    expect(html).toContain('<div class="c-artist-hero__media"><img class="c-artist-hero__image"');
    expect(html).toContain('alt="The band on stage"');
    expect(html).not.toContain("<video");
    expect(html).not.toContain("Pause");
  });

  it("ignores a video setting naming something that isn't a video, and leaves the picture unwrapped without one", () => {
    expect(render({ video: photo.id })).not.toContain("c-artist-hero__media");
    expect(render({})).not.toContain("c-artist-hero__media");
  });

  it("still shows with a video but no hero photo", () => {
    expect(render({ video: clip.id, showName: false, data: { ...data, image: null } })).toContain('<section class="c-artist-hero" aria-label="The Undertones"><div class="c-artist-hero__media">');
    expect(render({ showName: false, data: { ...data, image: null } })).toBe("");
  });

  it("hides the video for visitors who ask for less motion, even once it has started", () => {
    expect(artistHeroComponent.css).toMatch(/prefers-reduced-motion: reduce\)\s*\{\s*\.c-artist-hero__video,\s*\.c-artist-hero__pause \{\s*display: none;/);
  });
});
