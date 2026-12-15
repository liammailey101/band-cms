import { describe, expect, it } from "vitest";
import { releaseAlbum } from "./release-structured-data";
import type { SiteRelease } from "./releases-public";

const release: SiteRelease = {
  id: "r1",
  slug: "the-undertones",
  title: "The Undertones",
  type: "album",
  releaseDate: "1979-05-13",
  label: "Sire",
  artwork: null,
  tracks: [
    { title: "Family Entertainment", length: "2:31", lyrics: "" },
    { title: "Girls Don't Like It", length: null, lyrics: "" },
  ],
  streamingLinks: {},
  buyLinks: [],
  smartLink: null,
  preSaveLink: null,
  story: [],
  credits: "",
  personnel: [],
};

describe("Release structured data", () => {
  it("describes a Release as a schema.org MusicAlbum with its tracks", () => {
    expect(releaseAlbum(release, "The Undertones")).toEqual({
      "@context": "https://schema.org",
      "@type": "MusicAlbum",
      name: "The Undertones",
      byArtist: { "@type": "MusicGroup", name: "The Undertones" },
      datePublished: "1979-05-13",
      albumReleaseType: "https://schema.org/AlbumRelease",
      albumProductionType: "https://schema.org/StudioAlbum",
      recordLabel: { "@type": "Organization", name: "Sire" },
      numTracks: 2,
      track: [
        { "@type": "MusicRecording", position: 1, name: "Family Entertainment", duration: "PT2M31S" },
        { "@type": "MusicRecording", position: 2, name: "Girls Don't Like It" },
      ],
    });
  });

  it("names singles, EPs, live albums and compilations as schema.org has them, and leaves out what isn't known", () => {
    const bare = { ...release, label: "", tracks: [] };
    expect(releaseAlbum({ ...bare, type: "single" }, "")).toEqual({
      "@context": "https://schema.org",
      "@type": "MusicAlbum",
      name: "The Undertones",
      datePublished: "1979-05-13",
      albumReleaseType: "https://schema.org/SingleRelease",
    });
    expect(releaseAlbum({ ...bare, type: "ep" }, "").albumReleaseType).toBe("https://schema.org/EPRelease");
    expect(releaseAlbum({ ...bare, type: "live" }, "").albumProductionType).toBe("https://schema.org/LiveAlbum");
    expect(releaseAlbum({ ...bare, type: "compilation" }, "").albumProductionType).toBe("https://schema.org/CompilationAlbum");
    expect(releaseAlbum({ ...bare, type: "other" }, "")).not.toHaveProperty("albumReleaseType");
  });

  it("gives no publish date for a Release still to come", () => {
    expect(releaseAlbum(release, "", { upcoming: true })).not.toHaveProperty("datePublished");
  });

  it("gives lengths over an hour in hours", () => {
    expect(releaseAlbum({ ...release, tracks: [{ title: "Long one", length: "1:02:03", lyrics: "" }] }, "").track?.[0]).toMatchObject({ duration: "PT1H2M3S" });
  });
});
