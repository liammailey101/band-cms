import type { ClientBase } from "pg";

/**
 * What the Undertones migration (CONTEXT.md: Content import, "the one-off
 * Undertones move") reads from the old Undertones site: its Payload CMS
 * Postgres database, read in one read-only transaction. Only what Band CMS
 * can hold is read; club members are not (LL, 2026-12-11).
 */

export type SourceMedia = { id: number; filename: string; alt: string; caption: string | null; credit: string | null };

export type SourceArticle = {
  id: number;
  title: string;
  slug: string;
  status: string;
  /** ISO time; null when never given. */
  date: string | null;
  excerpt: string | null;
  /** Payload Lexical rich text. */
  body: unknown;
  coverImageId: number | null;
  authorName: string | null;
  /** "news", or another section of the old site such as "live-reviews". */
  category: string;
  createdAt: string;
};

export type SourceShow = {
  id: number;
  /** ISO time: the day of the show, at noon UTC; null when never given. */
  date: string | null;
  venue: string | null;
  city: string | null;
  country: string | null;
  slug: string;
  ticketUrl: string | null;
  /** "upcoming", "past", "cancelled" or "sold_out". */
  showStatus: string | null;
  /** Comma-separated. */
  support: string | null;
  notes: string | null;
  status: string;
  createdAt: string;
};

export type SourceSong = {
  title: string;
  lyricsPlain: string | null;
  /** Older Lexical lyrics, used when there are no plain ones. */
  lyrics: unknown;
  publishLyrics: boolean | null;
  writers: string | null;
  about: string | null;
};

/** A song with its own page on the old site, /music/songs/{slug}. */
export type SourceSongPage = SourceSong & { id: number; slug: string; createdAt: string };

export type SourceRelease = {
  id: number;
  title: string;
  slug: string;
  status: string;
  releaseDate: string | null;
  type: string;
  recordLabel: string | null;
  coverArtId: number | null;
  /** A streaming service's page for it, such as a Spotify album. */
  player: string | null;
  story: unknown;
  credits: string | null;
  createdAt: string;
  streamingLinks: { label: string; url: string }[];
  /** In running order. */
  tracks: { title: string | null; song: SourceSong | null }[];
};

export type SourceAlbum = {
  id: number;
  title: string;
  slug: string;
  status: string;
  description: string | null;
  coverPhotoId: number | null;
  createdAt: string;
  /** In the album's order. */
  photoIds: number[];
};

export type SourceVideo = { id: number; title: string; youtubeUrl: string; description: string | null; date: string | null };

export type SourceVideoSection = {
  id: number;
  title: string;
  slug: string;
  status: string;
  description: string | null;
  createdAt: string;
  videos: SourceVideo[];
};

export type UndertonesSnapshot = {
  media: SourceMedia[];
  articles: SourceArticle[];
  shows: SourceShow[];
  releases: SourceRelease[];
  /** In the order the old site lists them. */
  albums: SourceAlbum[];
  /** In the order the old site lists them. */
  videoSections: SourceVideoSection[];
  /** Videos in no section, which the old site shows nowhere. */
  looseVideos: SourceVideo[];
  socialLinks: { platform: string; url: string }[];
  pressPhotoIds: number[];
  songs: SourceSongPage[];
  /** How much the old site holds that the migration reads no further, for the report. */
  unread: UnreadCounts;
};

export type UnreadCounts = {
  members: number;
  /** Fan stories ("memories"); null when the old database has no such table. */
  memories: number | null;
  /** Links to a photographer's page on photos. */
  creditUrls: number;
  /** Shows with a presale code or link, a live review or a photo album linked. */
  presales: number;
  liveReviews: number;
  photoAlbums: number;
  /** The press kit's logo pack and one-sheet, where set. */
  pressKitFiles: number;
  /** Privacy and terms pages, the club page and the site settings: Pages and the Site frame, rebuilt by hand (#35). */
  legalPages: number;
};

const iso = (value: Date | string | null) => (value === null ? null : new Date(value).toISOString());

/** Read everything to migrate, in one read-only transaction so it is all from one moment. */
export async function readUndertones(client: ClientBase): Promise<UndertonesSnapshot> {
  await client.query("BEGIN TRANSACTION ISOLATION LEVEL REPEATABLE READ READ ONLY");
  try {
    const rows = async <T>(sql: string) => (await client.query(sql)).rows as T[];

    const media = (await rows<SourceMedia>("select id, filename, alt, caption, credit from media order by id")).map((m) => ({ ...m, alt: m.alt ?? "" }));

    const articles = (
      await rows<SourceArticle & { date: Date | null; createdAt: Date }>(
        `select id, title, slug, status::text as status, date, excerpt, body, cover_image_id as "coverImageId", author_name as "authorName", category::text as category, created_at as "createdAt" from articles order by date nulls last, id`,
      )
    ).map((a) => ({ ...a, date: iso(a.date), createdAt: iso(a.createdAt)! }));

    const shows = (
      await rows<SourceShow & { date: Date | null; createdAt: Date }>(
        `select id, date, venue, city, country, slug, ticket_url as "ticketUrl", show_status::text as "showStatus", support, notes, status::text as status, created_at as "createdAt" from tour_dates order by date, id`,
      )
    ).map((s) => ({ ...s, date: iso(s.date), createdAt: iso(s.createdAt)! }));

    const songs = (
      await rows<SourceSongPage & { createdAt: Date }>(
        `select id, title, slug, lyrics_plain as "lyricsPlain", lyrics, publish_lyrics as "publishLyrics", writers, about, created_at as "createdAt" from songs order by title, id`,
      )
    ).map((s) => ({ ...s, createdAt: iso(s.createdAt)! }));

    const links = await rows<{ parent: number; label: string; url: string }>(`select _parent_id as parent, label, url from releases_streaming_links order by _parent_id, _order`);
    const tracks = await rows<{ parent: number; title: string | null; song: SourceSong | null }>(
      `select t._parent_id as parent, t.title,
         case when s.id is null then null else json_build_object('title', s.title, 'lyricsPlain', s.lyrics_plain, 'lyrics', s.lyrics, 'publishLyrics', s.publish_lyrics, 'writers', s.writers, 'about', s.about) end as song
       from releases_track_list t left join songs s on s.id = t.song_id order by t._parent_id, t._order`,
    );
    const releases = (
      await rows<Omit<SourceRelease, "streamingLinks" | "tracks"> & { releaseDate: Date | null; createdAt: Date }>(
        `select id, title, slug, status::text as status, release_date as "releaseDate", type::text as type, record_label as "recordLabel", cover_art_id as "coverArtId", player, story, credits, created_at as "createdAt" from releases order by release_date nulls last, id`,
      )
    ).map((r) => ({
      ...r,
      releaseDate: iso(r.releaseDate),
      createdAt: iso(r.createdAt)!,
      streamingLinks: links.filter((l) => l.parent === r.id).map(({ label, url }) => ({ label, url })),
      tracks: tracks.filter((t) => t.parent === r.id).map(({ title, song }) => ({ title, song })),
    }));

    const albumPhotos = await rows<{ parent: number; media: number }>(`select parent_id as parent, media_id as media from albums_rels where path = 'photos' and media_id is not null order by parent_id, "order"`);
    const albums = (
      await rows<Omit<SourceAlbum, "photoIds"> & { createdAt: Date }>(
        `select id, title, slug, status::text as status, description, cover_photo_id as "coverPhotoId", created_at as "createdAt" from albums order by _order, id`,
      )
    ).map((a) => ({ ...a, createdAt: iso(a.createdAt)!, photoIds: albumPhotos.filter((p) => p.parent === a.id).map((p) => p.media) }));

    const videos = (
      await rows<SourceVideo & { date: Date | null }>(`select id, title, youtube_url as "youtubeUrl", description, date from videos order by id`)
    ).map((v) => ({ ...v, date: iso(v.date) }));
    const sectionVideos = await rows<{ parent: number; video: number }>(`select parent_id as parent, videos_id as video from video_sections_rels where path = 'videos' and videos_id is not null order by parent_id, "order"`);
    const videoById = new Map(videos.map((v) => [v.id, v]));
    const videoSections = (
      await rows<Omit<SourceVideoSection, "videos"> & { createdAt: Date }>(
        `select id, title, slug, status::text as status, description, created_at as "createdAt" from video_sections order by _order, id`,
      )
    ).map((s) => ({
      ...s,
      createdAt: iso(s.createdAt)!,
      videos: sectionVideos.filter((r) => r.parent === s.id).flatMap((r) => (videoById.has(r.video) ? [videoById.get(r.video)!] : [])),
    }));
    const inSection = new Set(sectionVideos.map((r) => r.video));

    const socialLinks = await rows<{ platform: string; url: string }>(`select platform, url from site_settings_social_links order by _order`);
    const pressPhotoIds = (await rows<{ media: number }>(`select media_id as media from press_kit_rels where path = 'pressPhotos' and media_id is not null order by "order"`)).map((r) => r.media);

    const count = async (sql: string) => Number((await rows<{ n: string }>(sql))[0].n);
    const hasMemories = (await rows<{ t: string | null }>(`select to_regclass('public.memories')::text as t`))[0].t !== null;
    const unread: UnreadCounts = {
      members: await count(`select count(*) as n from members`),
      memories: hasMemories ? await count(`select count(*) as n from memories`) : null,
      creditUrls: await count(`select count(*) as n from media where coalesce(credit_url, '') <> ''`),
      presales: await count(`select count(*) as n from tour_dates where coalesce(presale_code, '') <> '' or coalesce(presale_link, '') <> ''`),
      liveReviews: await count(`select count(*) as n from tour_dates where live_review_id is not null`),
      photoAlbums: await count(`select count(*) as n from tour_dates where photo_album_id is not null`),
      pressKitFiles: await count(`select count(logo_pack_id) + count(one_sheet_pdf_id) as n from press_kit`),
      legalPages: await count(`select count(*) as n from legal_pages where privacy is not null or terms is not null`),
    };

    return { media, articles, shows, releases, albums, videoSections, looseVideos: videos.filter((v) => !inSection.has(v.id)), socialLinks, pressPhotoIds, songs, unread };
  } finally {
    await client.query("ROLLBACK");
  }
}
