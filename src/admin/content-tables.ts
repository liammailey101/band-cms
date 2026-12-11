import { newsPosts, photoGalleries, releases, songs, videoGalleries, type ContentType } from "../db/schema";

/**
 * The Content types named by a title, and their tables (a Gig is named by its
 * venue and city instead: src/content/gig-names.ts). Admin search and the
 * breadcrumb read names from these.
 */
export const TITLED_CONTENT = {
  news: newsPosts,
  release: releases,
  "photo-gallery": photoGalleries,
  "video-gallery": videoGalleries,
  song: songs,
} as const satisfies Record<Exclude<ContentType, "gig">, unknown>;

/** What an item is called in the admin: its Draft's title when it has one, else its live title. */
export const adminTitle = (item: { title: string; draft: { title?: string } | null }) => item.draft?.title ?? item.title;
