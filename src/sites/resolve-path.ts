import type { DetailItem } from "../components/definition";
import { splitPagedPath } from "../components/paging";
import { liveNewsPost, sampleNewsPost } from "../content/news-public";
import { matchFitsDate, matchUrlPattern } from "../content/url-pattern";
import type { Db } from "../db/client";
import type { ContentType } from "../db/schema";
import { loadPreviewByToken, type PreviewRefusal } from "../page-builder/page-builder";
import { loadComponents, loadDetailLayouts, loadPublishedPage, type PublishedPage } from "./load-page";

/** Paths under this prefix show a Page's Draft by private link. Page addresses can't contain "_", so none clash. */
export const PREVIEW_PREFIX = "_preview";

type Site = { id: string; artistId: string };

/** What one address of a Site shows, with what its Components need to fill themselves in. */
export type ResolvedPath = {
  page: PublishedPage;
  isPreview: boolean;
  /** The Page's own address (a private preview's for previews), without any page number. */
  basePath: string;
  pageNumber: number;
  detail: DetailItem | null;
  detailPatterns: Partial<Record<ContentType, string>>;
  /** For the log: which Page, or which Draft by preview link. */
  served: { kind: "page" } | { kind: "detail"; contentType: ContentType; itemId: string } | { kind: "preview"; pageId: string };
};

export type PathRefusal = { refused: "not-found" } | { refused: "preview"; reason: PreviewRefusal };

/**
 * Find what a Site shows at an address, in this order: a Page at exactly
 * that address; page N of a Page's lists (`<address>/page/N`); an item of a
 * Content type through its Detail layout's URL pattern (such as
 * `/news/{slug}`). Private previews live under `/_preview/<token>`, also with
 * page numbers.
 */
export async function resolveSitePath(db: Db, site: Site, segments: string[], now: Date): Promise<ResolvedPath | PathRefusal> {
  const layouts = await loadDetailLayouts(db, site.id);
  const detailPatterns = Object.fromEntries(layouts.map((l) => [l.detailOf, l.pattern])) as ResolvedPath["detailPatterns"];

  if (segments[0] === PREVIEW_PREFIX) {
    const token = segments[1] ?? "";
    const paged = segments.length === 4 ? splitPagedPath(`/${segments.join("/")}`) : null;
    if (segments.length !== 2 && !paged) return { refused: "preview", reason: "unknown" };
    const preview = await loadPreviewByToken(db, site.id, token, { now });
    if ("refused" in preview) return { refused: "preview", reason: preview.refused };
    const sample = preview.detailOf === "news" ? await sampleNewsPost(db, site.artistId, now) : null;

    return {
      page: preview.page,
      isPreview: true,
      basePath: `/${PREVIEW_PREFIX}/${token}`,
      pageNumber: paged?.pageNumber ?? 1,
      detail: sample ? { type: "news", post: sample } : null,
      detailPatterns,
      served: { kind: "preview", pageId: preview.pageId },
    };
  }

  const path = "/" + segments.join("/");
  const exact = await loadPublishedPage(db, site.id, path);
  if (exact) return { page: exact, isPreview: false, basePath: path, pageNumber: 1, detail: null, detailPatterns, served: { kind: "page" } };

  const paged = splitPagedPath(path);
  const base = paged && (await loadPublishedPage(db, site.id, paged.basePath));
  if (paged && base) {
    return { page: base, isPreview: false, basePath: paged.basePath, pageNumber: paged.pageNumber, detail: null, detailPatterns, served: { kind: "page" } };
  }

  for (const layout of layouts) {
    const match = matchUrlPattern(layout.pattern, path);
    if (!match || layout.detailOf !== "news") continue;
    const post = await liveNewsPost(db, site.artistId, match.slug, now);
    if (!post || !matchFitsDate(match, post.publishedAt)) continue;
    return {
      page: { title: post.title, seoTitle: null, seoDescription: post.summary || null, components: await loadComponents(db, layout.id) },
      isPreview: false,
      basePath: path,
      pageNumber: 1,
      detail: { type: "news", post },
      detailPatterns,
      served: { kind: "detail", contentType: "news", itemId: post.id },
    };
  }
  return { refused: "not-found" };
}
