/** The kinds of Content, by their stored names. Its own module, with no imports, so browser code (the redirect rows) can use it without the database schema. */
export const CONTENT_TYPE_NAMES = ["news", "gig", "release", "photo-gallery", "video-gallery", "song"] as const;
