import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { SiteRelease } from "../content/releases-public";
import { ReleaseDiscography, ReleaseHeader, releaseDiscographyComponent, releaseHeaderComponent } from "./releases";

const release: SiteRelease = {
  id: "r1",
  slug: "hypnotised",
  title: "Hypnotised",
  type: "album",
  releaseDate: "1980-04-21",
  label: "Sire",
  artwork: null,
  tracks: [{ title: "More Songs About Chocolate and Girls", length: "2:18", lyrics: "" }],
  streamingLinks: {},
  buyLinks: [],
  smartLink: null,
  preSaveLink: null,
  story: [],
  credits: "",
  personnel: [],
};

describe("Release header", () => {
  it("puts the Release on the Page as a schema.org MusicAlbum, by the Artist", () => {
    const html = renderToStaticMarkup(
      <ReleaseHeader {...(releaseHeaderComponent.defaults as Parameters<typeof ReleaseHeader>[0])} data={{ release, upcoming: false, artistName: "The Undertones" }} />,
    );
    const json = html.match(/<script type="application\/ld\+json">(.*?)<\/script>/)?.[1];
    expect(JSON.parse(json!)).toMatchObject({ "@type": "MusicAlbum", name: "Hypnotised", byArtist: { name: "The Undertones" }, numTracks: 1 });
  });
});

describe("Text discography", () => {
  it("lists each Release as a line of kind, year and title, with no artwork", () => {
    const listed = { ...release, href: "/releases/hypnotised", cover: { src: "/_media/c.webp", srcSet: "", width: 600, height: 600, alt: "", focus: null }, upcoming: false };
    const html = renderToStaticMarkup(
      <ReleaseDiscography
        {...(releaseDiscographyComponent.defaults as Parameters<typeof ReleaseDiscography>[0])}
        layout="text"
        data={{ releases: [listed], types: ["album"], chosen: null, basePath: "/releases" } as never}
      />,
    );
    expect(html).toContain("c-release-discography--text");
    expect(html).not.toContain("<img");
    expect(html).toContain('<time dateTime="1980-04-21">1980</time>');
    expect(html).toContain('<a href="/releases/hypnotised">Hypnotised</a>');
  });
});
