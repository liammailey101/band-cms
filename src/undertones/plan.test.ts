import { describe, expect, it } from "vitest";
import { blocksFromLexical, textFromLexical } from "./lexical";
import { migrationId, planMigration } from "./plan";
import type { UndertonesSnapshot } from "./source";

const ARTIST = "5b0f8a7e-3c1d-4a8b-9e2f-1a2b3c4d5e6f";

const text = (t: string, extra: object = {}) => ({ type: "text", text: t, format: 0, ...extra });
const root = (...children: object[]) => ({ root: { type: "root", children } });

function snapshot(over: Partial<UndertonesSnapshot> = {}): UndertonesSnapshot {
  return {
    media: [],
    articles: [],
    shows: [],
    releases: [],
    albums: [],
    videoSections: [],
    looseVideos: [],
    socialLinks: [],
    pressPhotoIds: [],
    songs: [],
    unread: { members: 0, memories: null, creditUrls: 0, presales: 0, liveReviews: 0, photoAlbums: 0, pressKitFiles: 0, legalPages: 0 },
    ...over,
  };
}

describe("Payload rich text to Band CMS rich text", () => {
  it("keeps headings and paragraphs, with links written as [words](address) and line breaks", () => {
    const body = root(
      { type: "heading", tag: "h2", children: [text("Tour news")] },
      {
        type: "paragraph",
        children: [text("Tickets from "), { type: "link", fields: { url: "https://x.test" }, children: [text("our shop", { format: 1 })] }, { type: "linebreak" }, text("now.")],
      },
      { type: "paragraph", children: [] },
      { type: "heading", tag: "h3", children: [text("Support")] },
    );
    expect(blocksFromLexical(body)).toEqual([
      { type: "heading", level: 2, text: "Tour news" },
      { type: "paragraph", text: "Tickets from [our shop](https://x.test)\nnow." },
      { type: "heading", level: 3, text: "Support" },
    ]);
  });

  it("turns lists into one paragraph of lines, and quotes into paragraphs", () => {
    const body = root(
      { type: "list", tag: "ul", children: [{ type: "listitem", children: [text("Belfast")] }, { type: "listitem", children: [text("Derry")] }] },
      { type: "list", tag: "ol", children: [{ type: "listitem", children: [text("One")] }, { type: "listitem", children: [text("Two")] }] },
      { type: "quote", children: [text("Teenage dreams, so hard to beat")] },
    );
    expect(blocksFromLexical(body)).toEqual([
      { type: "paragraph", text: "• Belfast\n• Derry" },
      { type: "paragraph", text: "1. One\n2. Two" },
      { type: "paragraph", text: "Teenage dreams, so hard to beat" },
    ]);
  });

  it("keeps a link's words but leaves out what would break it, and keeps a refused address's words plain", () => {
    const link = (url: string, ...children: object[]) => ({ type: "link", fields: { linkType: "custom", url }, children });
    const body = root({
      type: "paragraph",
      children: [
        link("https://en.wikipedia.org/wiki/Teenage_Kicks_(song)", text("Teenage [Kicks]")),
        text(", "),
        link("/tour-dates", text("dates"), { type: "linebreak" }, text("here")),
        text(", "),
        link("javascript:alert(1)", text("click")),
        text(", "),
        link("https://x.test", text("")),
      ],
    });
    expect(blocksFromLexical(body)).toEqual([
      { type: "paragraph", text: "[Teenage Kicks](https://en.wikipedia.org/wiki/Teenage_Kicks_%28song%29), [dates here](/tour-dates), click," },
    ]);
  });

  it("writes lyrics as plain words, without link addresses", () => {
    const body = root({ type: "paragraph", children: [text("Hear it "), { type: "link", fields: { url: "https://x.test" }, children: [text("here")] }] });
    expect(textFromLexical(body)).toBe("Hear it here");
  });

  it("reads nothing from an empty or missing body", () => {
    expect(blocksFromLexical(null)).toEqual([]);
    expect(blocksFromLexical({})).toEqual([]);
    expect(textFromLexical(root({ type: "paragraph", children: [text("Line one")] }, { type: "paragraph", children: [text("Line two")] }))).toBe("Line one\n\nLine two");
  });
});

describe("planning the Undertones migration", () => {
  it("gives every item an id that is the same on every run, and different per Artist", () => {
    expect(migrationId(ARTIST, "gigs", 7)).toBe(migrationId(ARTIST, "gigs", 7));
    expect(migrationId(ARTIST, "gigs", 7)).not.toBe(migrationId(ARTIST, "gigs", 8));
    expect(migrationId(ARTIST, "gigs", 7)).not.toBe(migrationId(ARTIST, "releases", 7));
    expect(migrationId(ARTIST, "gigs", 7)).not.toBe(migrationId("6b0f8a7e-3c1d-4a8b-9e2f-1a2b3c4d5e6f", "gigs", 7));
    expect(migrationId(ARTIST, "gigs", 7)).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
  });

  it("carries media with its alt text, named by its file", () => {
    const plan = planMigration(ARTIST, snapshot({ media: [{ id: 3, filename: "derry-1977.jpg", alt: "The band in Derry", caption: null, credit: null }] }));
    expect(plan.media).toEqual([{ id: migrationId(ARTIST, "media", 3), sourceId: 3, filename: "derry-1977.jpg", altText: "The band in Derry" }]);
  });

  it("makes News posts of articles, dated as on the old site, with drafts kept as Drafts", () => {
    const plan = planMigration(
      ARTIST,
      snapshot({
        media: [{ id: 3, filename: "cover.jpg", alt: "Cover", caption: null, credit: null }],
        articles: [
          { id: 1, title: "New dates", slug: "new-dates", status: "published", date: "2026-11-02T09:30:00.000Z", excerpt: "More shows", body: root({ type: "paragraph", children: [text("Hello")] }), coverImageId: 3, authorName: null, category: "news", createdAt: "2026-10-01T00:00:00.000Z" },
          { id: 2, title: "Unfinished", slug: "unfinished", status: "draft", date: null, excerpt: null, body: null, coverImageId: null, authorName: "Mickey", category: "news", createdAt: "2026-10-01T00:00:00.000Z" },
        ],
      }),
    );
    expect(plan.news).toEqual([
      {
        id: migrationId(ARTIST, "news", 1),
        sourceId: 1,
        publishedAt: new Date("2026-11-02T09:30:00.000Z"),
        input: { title: "New dates", slug: "new-dates", summary: "More shows", body: "Hello", coverImage: migrationId(ARTIST, "media", 3), tags: "", author: "" },
        bodyWithoutLinks: "Hello",
      },
      { id: migrationId(ARTIST, "news", 2), sourceId: 2, publishedAt: null, input: { title: "Unfinished", slug: "unfinished", summary: "", body: "", coverImage: "", tags: "", author: "Mickey" }, bodyWithoutLinks: "" },
    ]);
    expect(plan.notCarried).not.toContainEqual(expect.stringContaining("author"));
  });

  it("makes Gigs of tour dates, on their UK day, with support acts one per line", () => {
    const show = { id: 9, date: "1979-10-23T12:00:00.000Z", venue: "Ulster Hall", city: "Belfast", country: "Northern Ireland", slug: "1979-10-23-ulster-hall-belfast", ticketUrl: null, showStatus: "past", support: "The Moondogs, Idle Threats", notes: "Great night", status: "published", createdAt: "2026-12-01T10:00:00.000Z" } as const;
    const plan = planMigration(
      ARTIST,
      snapshot({
        shows: [
          show,
          { ...show, id: 10, date: "2027-03-21T12:00:00.000Z", slug: "2027-03-21-valencia", ticketUrl: "https://tickets.test/v", showStatus: "upcoming", support: null, notes: null },
          { ...show, id: 11, slug: "a", showStatus: "upcoming", support: null, notes: null },
          { ...show, id: 12, slug: "b", showStatus: "sold_out", support: null, notes: null },
          { ...show, id: 13, slug: "c", showStatus: "cancelled", support: null, notes: null },
        ],
      }),
    );
    expect(plan.gigs[0]).toEqual({
      id: migrationId(ARTIST, "gigs", 9),
      sourceId: 9,
      publishedAt: new Date("2026-12-01T10:00:00.000Z"),
      input: {
        slug: "1979-10-23-ulster-hall-belfast",
        date: "1979-10-23",
        time: "",
        venue: "Ulster Hall",
        city: "Belfast",
        country: "Northern Ireland",
        ticketUrl: "",
        status: "on-sale",
        supportActs: "The Moondogs\nIdle Threats",
        setList: "",
        galleryUrl: "",
      },
    });
    expect(plan.gigs.map((g) => g.input.status)).toEqual(["on-sale", "on-sale", "tickets-soon", "sold-out", "cancelled"]);
    expect(plan.notCarried).toContainEqual(expect.stringContaining("1 Gig"));
  });

  it("makes Releases with tracks from songs, lyrics only where the old site published them, and streaming links by service", () => {
    const song = { title: "Teenage Kicks", lyricsPlain: "Are teenage dreams so hard to beat?", lyrics: null, publishLyrics: true, writers: "John O'Neill", about: null };
    const plan = planMigration(
      ARTIST,
      snapshot({
        media: [{ id: 5, filename: "tk.jpg", alt: "Sleeve", caption: null, credit: null }],
        releases: [
          {
            id: 4,
            title: "Teenage Kicks",
            slug: "teenage-kicks",
            status: "published",
            releaseDate: "1978-09-21T00:00:00.000Z",
            type: "ep",
            recordLabel: "Good Vibrations",
            coverArtId: 5,
            player: "https://open.spotify.com/album/abc",
            story: root({ type: "paragraph", children: [text("Recorded in Belfast.")] }),
            credits: "Produced by the band",
            createdAt: "2026-12-01T10:00:00.000Z",
            streamingLinks: [{ label: "Apple Music", url: "https://music.apple.com/x" }, { label: "Napster", url: "https://napster.test/x" }],
            tracks: [
              { title: null, song },
              { title: "Smarter Than U", song: { ...song, title: "Smarter Than You", lyricsPlain: "", lyrics: root({ type: "paragraph", children: [text("Words")] }) } },
              { title: "Emergency Cases", song: { ...song, publishLyrics: false } },
              { title: "True Confessions", song: null },
            ],
          },
        ],
      }),
    );
    expect(plan.releases[0]).toEqual({
      id: migrationId(ARTIST, "releases", 4),
      sourceId: 4,
      publishedAt: new Date("2026-12-01T10:00:00.000Z"),
      input: {
        title: "Teenage Kicks",
        slug: "teenage-kicks",
        type: "ep",
        releaseDate: "1978-09-21",
        label: "Good Vibrations",
        artwork: migrationId(ARTIST, "media", 5),
        tracks: [
          { title: "Teenage Kicks", length: "", lyrics: "Are teenage dreams so hard to beat?" },
          { title: "Smarter Than U", length: "", lyrics: "Words" },
          { title: "Emergency Cases", length: "", lyrics: "" },
          { title: "True Confessions", length: "", lyrics: "" },
        ],
        streamingLinks: { "apple-music": "https://music.apple.com/x", spotify: "https://open.spotify.com/album/abc" },
        buyLinks: "",
        smartLink: "",
        preSaveLink: "",
        story: "Recorded in Belfast.",
        credits: "Produced by the band",
        personnel: "",
      },
    });
    expect(plan.notCarried).toContainEqual(expect.stringContaining("Napster"));
  });

  it("makes Songs of the old song pages, at the same address, live, with lyrics only where the old site published them", () => {
    const song = { title: "Teenage Kicks", lyricsPlain: "Are teenage dreams\nso hard to beat?", lyrics: null, publishLyrics: true, writers: "John O'Neill", about: "Written in 1977." };
    const plan = planMigration(
      ARTIST,
      snapshot({
        songs: [
          { ...song, id: 7, slug: "teenage-kicks", createdAt: "2026-12-01T10:00:00.000Z" },
          { ...song, id: 8, title: "Jimmy Jimmy", slug: "jimmy-jimmy", publishLyrics: false, writers: null, about: null, createdAt: "2026-12-02T10:00:00.000Z" },
        ],
      }),
    );
    expect(plan.songs).toEqual([
      {
        id: migrationId(ARTIST, "songs", 7),
        sourceId: 7,
        publishedAt: new Date("2026-12-01T10:00:00.000Z"),
        input: { title: "Teenage Kicks", slug: "teenage-kicks", writers: "John O'Neill", notes: "Written in 1977.", lyrics: "Are teenage dreams\nso hard to beat?" },
      },
      { id: migrationId(ARTIST, "songs", 8), sourceId: 8, publishedAt: new Date("2026-12-02T10:00:00.000Z"), input: { title: "Jimmy Jimmy", slug: "jimmy-jimmy", writers: "", notes: "", lyrics: "" } },
    ]);
    expect(plan.notCarried).not.toContainEqual(expect.stringContaining("song"));
  });

  it("makes Photo galleries of albums, with each photo's caption and credit, dated from the title where it has one", () => {
    const plan = planMigration(
      ARTIST,
      snapshot({
        media: [
          { id: 1, filename: "a.jpg", alt: "A", caption: "On stage", credit: "Photo: Larry Doherty" },
          { id: 2, filename: "b.jpg", alt: "B", caption: null, credit: null },
        ],
        albums: [
          { id: 20, title: "Leopardstown 16th June 2011", slug: "leopardstown", status: "published", description: null, coverPhotoId: 2, createdAt: "2026-12-06T20:37:53.734Z", photoIds: [1, 2] },
          { id: 21, title: "Derry 1977", slug: "derry-1977", status: "draft", description: "Early days", coverPhotoId: null, createdAt: "2026-12-06T20:37:53.734Z", photoIds: [2] },
          { id: 22, title: "Live Photos", slug: "live-photos", status: "published", description: null, coverPhotoId: null, createdAt: "2026-12-06T20:37:53.734Z", photoIds: [] },
        ],
      }),
    );
    expect(plan.photoGalleries[0]).toEqual({
      id: migrationId(ARTIST, "photoGalleries", 20),
      sourceId: 20,
      publishedAt: new Date("2026-12-06T20:37:53.734Z"),
      input: {
        title: "Leopardstown 16th June 2011",
        slug: "leopardstown",
        date: "2011-06-16",
        description: "",
        cover: migrationId(ARTIST, "media", 2),
        photos: [
          { media: migrationId(ARTIST, "media", 1), caption: "On stage", credit: "Photo: Larry Doherty" },
          { media: migrationId(ARTIST, "media", 2), caption: "", credit: "" },
        ],
        add: [],
      },
    });
    expect(plan.photoGalleries[1]).toMatchObject({ publishedAt: null, input: { date: "1977-01-01", description: "Early days", cover: "" } });
    expect(plan.photoGalleries[2].input.date).toBe("2026-12-06");
    expect(plan.notCarried).not.toContainEqual(expect.stringContaining("Derry 1977"));
  });

  it("makes Video galleries of video sections, and keeps videos in no section in an unpublished gallery", () => {
    const video = { id: 83, title: "Part 1", youtubeUrl: "https://www.youtube.com/watch?v=o0a9A-iHpdg", description: "Documentary, 2001", date: "2001-06-30T23:30:00.000Z" };
    const plan = planMigration(
      ARTIST,
      snapshot({
        videoSections: [{ id: 10, title: "Teenage Kicks documentary", slug: "teenage-kicks-documentary", status: "published", description: "The 2001 documentary", createdAt: "2026-12-06T20:39:50.801Z", videos: [video] }],
        looseVideos: [{ ...video, id: 90, youtubeUrl: "https://youtu.be/fDA4pon6uMQ", description: null, date: null }],
      }),
    );
    expect(plan.videoGalleries).toEqual([
      {
        id: migrationId(ARTIST, "videoGalleries", 10),
        sourceId: 10,
        publishedAt: new Date("2026-12-06T20:39:50.801Z"),
        input: {
          title: "Teenage Kicks documentary",
          slug: "teenage-kicks-documentary",
          date: "2026-12-06",
          description: "The 2001 documentary",
          cover: "",
          videos: [{ source: "youtube", ref: "o0a9A-iHpdg", title: "Part 1", description: "Documentary, 2001", date: "2001-07-01", captions: "" }],
          addLinks: "",
          addUploads: [],
        },
      },
      {
        id: migrationId(ARTIST, "videoGalleries", 0),
        sourceId: 0,
        publishedAt: null,
        input: expect.objectContaining({ slug: "videos-not-in-a-section", videos: [{ source: "youtube", ref: "fDA4pon6uMQ", title: "Part 1", description: "", date: "", captions: "" }] }),
      },
    ]);
    expect(plan.notCarried).not.toContainEqual(expect.stringContaining("dates of"));
  });

  it("fills the Artist profile's social links and press photos", () => {
    const plan = planMigration(
      ARTIST,
      snapshot({
        media: [{ id: 14, filename: "press.png", alt: "Press", caption: null, credit: null }],
        socialLinks: [{ platform: "Instagram", url: "https://www.instagram.com/theundertones.official" }],
        pressPhotoIds: [14],
      }),
    );
    expect(plan.profile).toEqual({ socialLinks: ["https://www.instagram.com/theundertones.official"], pressPhotos: [migrationId(ARTIST, "media", 14)] });
  });

  it("keeps a live post the old site never dated live, dated the day it was added", () => {
    const plan = planMigration(
      ARTIST,
      snapshot({
        articles: [{ id: 5, title: "Old news", slug: "old-news", status: "published", date: null, excerpt: null, body: null, coverImageId: null, authorName: null, category: "news", createdAt: "2026-10-01T00:00:00.000Z" }],
      }),
    );
    expect(plan.news[0].publishedAt).toEqual(new Date("2026-10-01T00:00:00.000Z"));
  });

  it("tags live reviews and club posts so their Site can lay them out apart, and names any other section", () => {
    const article = { title: "Post", status: "published", date: null, excerpt: null, body: null, coverImageId: null, authorName: null, createdAt: "2026-10-01T00:00:00.000Z" };
    const plan = planMigration(
      ARTIST,
      snapshot({
        articles: [
          { ...article, id: 1, slug: "news", category: "news" },
          { ...article, id: 2, slug: "review", category: "live-reviews" },
          { ...article, id: 3, slug: "club-post", category: "rocking-humdingers-club" },
          { ...article, id: 4, slug: "other", category: "interviews" },
        ],
      }),
    );
    expect(plan.news.map((n) => n.input.tags)).toEqual(["", "live review", "club", ""]);
    expect(plan.notCarried.filter((line) => line.includes("section"))).toEqual([
      'The "interviews" section of 1 article: they become News posts, and lose their old section\'s address.',
    ]);
  });

  it("carries links in News posts, and names only those whose address Band CMS refuses", () => {
    const link = (url: string) => ({ type: "link", fields: { linkType: "custom", url }, children: [text("here")] });
    const article = { id: 6, title: "Links", slug: "links", status: "published", date: null, excerpt: null, coverImageId: null, authorName: null, category: "news", createdAt: "2026-10-01T00:00:00.000Z" };
    const plan = planMigration(
      ARTIST,
      snapshot({
        articles: [
          { ...article, body: root({ type: "paragraph", children: [link("https://www.bbc.co.uk/news")] }) },
          { ...article, id: 7, slug: "bad-link", body: root({ type: "paragraph", children: [link("ftp://old.test/file")] }) },
          { ...article, id: 8, slug: "no-words", body: root({ type: "paragraph", children: [{ type: "link", fields: { url: "https://x.test" }, children: [text(" ")] }] }) },
        ],
      }),
    );
    expect(plan.news[0]).toMatchObject({ input: { body: "[here](https://www.bbc.co.uk/news)" }, bodyWithoutLinks: "here" });
    expect(plan.notCarried.filter((line) => /link/i.test(line))).toEqual([
      'The link to ftp://old.test/file in the News post "bad-link": Band CMS links only to web, email and Site addresses, so its words are kept.',
      'The link to https://x.test in the News post "no-words": it has no words to link.',
    ]);
  });

  it("says gig notes are left out by decision, as the old site never showed them", () => {
    const show = { id: 1, date: "1979-10-23T12:00:00.000Z", venue: "Ulster Hall", city: null, country: null, slug: "ulster-hall", ticketUrl: null, showStatus: "past", support: null, notes: "Great night", status: "published", createdAt: "2026-12-01T10:00:00.000Z" };
    const plan = planMigration(ARTIST, snapshot({ shows: [show] }));
    expect(plan.notCarried).toContainEqual('Notes ("About the show") on 1 Gig: left out by decision (#83), as the old site never showed them.');
  });

  it("leaves out shows with no date or venue, and says so", () => {
    const show = { id: 1, date: null, venue: "Ulster Hall", city: null, country: null, slug: "no-date", ticketUrl: null, showStatus: null, support: null, notes: null, status: "published", createdAt: "2026-12-01T10:00:00.000Z" };
    const plan = planMigration(ARTIST, snapshot({ shows: [show, { ...show, id: 2, date: "1979-01-01T12:00:00.000Z", venue: null, slug: "no-venue" }] }));
    expect(plan.gigs).toEqual([]);
    expect(plan.notCarried).toEqual(expect.arrayContaining([expect.stringContaining('"no-date": it has no date'), expect.stringContaining('"no-venue": it has no venue')]));
  });

  it("reports what the old site holds that is not read", () => {
    const plan = planMigration(ARTIST, snapshot({ unread: { members: 2, memories: 1, creditUrls: 13, presales: 1, liveReviews: 0, photoAlbums: 0, pressKitFiles: 0, legalPages: 1 } }));
    expect(plan.notCarried).toEqual(
      expect.arrayContaining([
        expect.stringContaining("2 club members"),
        expect.stringContaining("1 fan story"),
        expect.stringContaining("13 photos"),
        expect.stringContaining("Presale codes or links on 1 show"),
        expect.stringContaining("privacy and terms"),
      ]),
    );
  });
});
