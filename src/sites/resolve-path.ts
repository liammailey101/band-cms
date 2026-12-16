import { DESIGN_PREVIEW_PREFIX, DRAFTS_PAGE_SEGMENT, loadDesignDrafts, loadDesignPreview, templateDetailLayouts, templatePage } from "../ai/design-preview";
import type { DetailItem, TaggedDetailPattern } from "../components/definition";
import { detailPatternFor } from "../components/detail-links";
import { splitPagedPath } from "../components/paging";
import { formatSiteDay, isoSiteDate, middayOf } from "../content/dates";
import { gigName } from "../content/gig-names";
import { draftGig, liveGig, sampleGig } from "../content/gigs-public";
import { draftNewsPost, liveNewsPost, sampleNewsPost } from "../content/news-public";
import { RELEASE_TYPE_LABELS } from "../content/release-names";
import { draftRelease, liveRelease, sampleRelease } from "../content/releases-public";
import { draftPhotoGallery, liveGallery, sampleGallery } from "../content/photo-galleries-public";
import { draftVideoGallery, liveVideoGallery, sampleVideoGallery } from "../content/video-galleries-public";
import { draftSong, liveSong, sampleSong } from "../content/songs-public";
import { currentSlugOf } from "../content/old-slugs";
import { fillUrlPattern, matchFitsDate, matchUrlPattern, type PatternMatch } from "../content/url-pattern";
import type { Db } from "../db/client";
import type { ContentType } from "../db/schema";
import { loadPreviewByToken, type PreviewRefusal } from "../page-builder/page-builder";
import { loadComponents, loadDetailLayouts, loadPublishedFrame, loadPublishedPage, type PublishedPage } from "./load-page";
import { legalDocumentAt, LEGAL_TITLES, type LegalDocument } from "./legal-documents";
import { withSiteFrame } from "./site-frame";
import { bookedTakeovers, describeTakeover, takeoverPathAt } from "./home-takeover";
import { pageHooks, type PageHooks } from "./page-hooks";
import { matchRedirects } from "./redirects";
import { loadRedirectRules } from "./site-redirects";
import type { SiteTheme } from "../themes/themes";
import type { ResolvedMedia } from "../components/media";

/** Paths under this prefix show a Page's Draft by private link. Page addresses can't contain "_", so none clash. */
export const PREVIEW_PREFIX = "_preview";

type Site = { id: string; artistId: string };

/** A Content item found at an address, as its Detail layout shows it. */
type FoundItem = { detail: DetailItem; id: string; title: string; description: string | null; tags: string[]; /** For its address's {year} and {month}; none for undated types. */ date?: Date };

/**
 * How each Content type's items are found for its Detail layout: the live
 * item an address names (only if its date fits the address's year and month),
 * and a sample for the layout's preview that is never an unpublished item.
 */
const DETAIL_ITEMS: Record<ContentType, {
  find: (db: Db, artistId: string, match: PatternMatch, now: Date) => Promise<FoundItem | null>;
  /** `tag` is a tagged layout's tag; `leaveOut` the tags whose posts the main layout never shows. */
  sample: (db: Db, artistId: string, now: Date, tag: string | null, leaveOut: string[]) => Promise<DetailItem>;
  /** One item as its Draft would show it, for that item's private preview (#255); null if the Artist has no such item. */
  draft: (db: Db, artistId: string, itemId: string, now: Date) => Promise<DetailItem | null>;
}> = {
  news: {
    async find(db, artistId, match, now) {
      const post = await liveNewsPost(db, artistId, { slug: match.slug }, now);
      if (!post || !matchFitsDate(match, post.publishedAt)) return null;
      return { detail: { type: "news", post }, id: post.id, title: post.title, description: post.summary || null, tags: post.tags, date: post.publishedAt };
    },
    sample: async (db, artistId, now, tag, leaveOut) => ({ type: "news", post: await sampleNewsPost(db, artistId, now, tag ? { tag } : { leaveOut }) }),
    draft: async (db, artistId, itemId, now) => {
      const post = await draftNewsPost(db, artistId, itemId, now);
      return post && { type: "news", post };
    },
  },
  gig: {
    async find(db, artistId, match) {
      const gig = await liveGig(db, artistId, match.slug);
      if (!gig || !matchFitsDate(match, middayOf(gig.date))) return null;
      return { detail: { type: "gig", gig }, id: gig.id, title: `${gigName(gig)}, ${formatSiteDay(gig.date)}`, description: null, tags: [], date: middayOf(gig.date) };
    },
    sample: async (db, artistId, now) => ({ type: "gig", gig: await sampleGig(db, artistId, isoSiteDate(now)) }),
    draft: async (db, artistId, itemId) => {
      const gig = await draftGig(db, artistId, itemId);
      return gig && { type: "gig", gig };
    },
  },
  release: {
    async find(db, artistId, match) {
      const release = await liveRelease(db, artistId, match.slug);
      if (!release || !matchFitsDate(match, middayOf(release.releaseDate))) return null;
      const description = `${RELEASE_TYPE_LABELS[release.type]}, ${formatSiteDay(release.releaseDate)}`;
      return { detail: { type: "release", release }, id: release.id, title: release.title, description, tags: [], date: middayOf(release.releaseDate) };
    },
    sample: async (db, artistId, now) => ({ type: "release", release: await sampleRelease(db, artistId, isoSiteDate(now)) }),
    draft: async (db, artistId, itemId) => {
      const release = await draftRelease(db, artistId, itemId);
      return release && { type: "release", release };
    },
  },
  "photo-gallery": {
    async find(db, artistId, match) {
      const gallery = await liveGallery(db, artistId, { slug: match.slug });
      if (!gallery || !matchFitsDate(match, middayOf(gallery.date))) return null;
      return { detail: { type: "photo-gallery", gallery }, id: gallery.id, title: gallery.title, description: null, tags: [], date: middayOf(gallery.date) };
    },
    sample: async (db, artistId, now) => ({ type: "photo-gallery", gallery: await sampleGallery(db, artistId, isoSiteDate(now)) }),
    draft: async (db, artistId, itemId) => {
      const gallery = await draftPhotoGallery(db, artistId, itemId);
      return gallery && { type: "photo-gallery", gallery };
    },
  },
  "video-gallery": {
    async find(db, artistId, match) {
      const gallery = await liveVideoGallery(db, artistId, { slug: match.slug });
      if (!gallery || !matchFitsDate(match, middayOf(gallery.date))) return null;
      return { detail: { type: "video-gallery", gallery }, id: gallery.id, title: gallery.title, description: gallery.description || null, tags: [], date: middayOf(gallery.date) };
    },
    sample: async (db, artistId, now) => ({ type: "video-gallery", gallery: await sampleVideoGallery(db, artistId, isoSiteDate(now)) }),
    draft: async (db, artistId, itemId) => {
      const gallery = await draftVideoGallery(db, artistId, itemId);
      return gallery && { type: "video-gallery", gallery };
    },
  },
  song: {
    // Songs have no date, so their patterns have no year or month to check.
    async find(db, artistId, match) {
      const song = await liveSong(db, artistId, match.slug);
      if (!song) return null;
      return { detail: { type: "song", song }, id: song.id, title: song.title, description: song.writers ? `Written by ${song.writers}` : null, tags: [] };
    },
    sample: async (db, artistId) => ({ type: "song", song: await sampleSong(db, artistId) }),
    draft: async (db, artistId, itemId) => {
      const song = await draftSong(db, artistId, itemId);
      return song && { type: "song", song };
    },
  },
};

/**
 * The item a design preview's Detail layout shows at an address: the
 * Artist's live item the address names, else a sample (#295).
 */
export async function previewDetailItem(db: Db, artistId: string, contentType: ContentType, match: PatternMatch, now: Date): Promise<DetailItem> {
  const found = await DETAIL_ITEMS[contentType].find(db, artistId, match, now);
  return found?.detail ?? DETAIL_ITEMS[contentType].sample(db, artistId, now, null, []);
}

/** What one address of a Site shows, with what its Components need to fill themselves in. */
export type ResolvedPath = {
  page: PublishedPage;
  isPreview: boolean;
  /** The Page's own address (a private preview's for previews), without any page number. */
  basePath: string;
  pageNumber: number;
  detail: DetailItem | null;
  detailPatterns: Partial<Record<ContentType, string>>;
  taggedDetailPatterns: TaggedDetailPattern[];
  /** What customer CSS can tell this Page by (src/sites/page-hooks.ts). */
  hooks: PageHooks;
  /** In a preview of the home Page or of a Page booked as a Home takeover: which takeovers are booked, for Staff. */
  previewNote?: string | null;
  /** The Theme to show instead of the Site's own: a design preview's. */
  theme?: SiteTheme;
  /** The refining screen's aiming preview (#212): parts of the Page can be clicked to aim the next suggestion. */
  aim?: boolean;
  /** Pictures shown by id that aren't in the Artist's media library: a New Site wizard's photos in its previews (#295). */
  media?: ResolvedMedia[];
  /** For the log: which Page, or which Draft by preview link. */
  served:
    | { kind: "page" }
    | { kind: "detail"; contentType: ContentType; itemId: string }
    | { kind: "preview"; pageId: string; itemId: string | null }
    | { kind: "design-preview"; directionId: string }
    | { kind: "design-drafts"; sessionId: string }
    | { kind: "wizard-preview"; directionId: string }
    | { kind: "legal"; document: LegalDocument };
};

/** Where a Site's own Page not found lives: shown, with a 404, at any address with nothing there. */
export const NOT_FOUND_PATH = "/not-found";

export type PathRefusal = { refused: "not-found" } | { refused: "preview"; reason: PreviewRefusal };

/** An old address: where it moved to (sent on permanently). */
export type PathRedirect = { redirect: string };

/** The URL patterns a Site's live Detail layouts give its items: one main pattern a Content type, and any for one tag. */
export function detailRoutesOf(layouts: readonly { pattern: string; detailOf: ContentType; detailTag: string | null }[]): Pick<ResolvedPath, "detailPatterns" | "taggedDetailPatterns"> {
  return {
    detailPatterns: Object.fromEntries(layouts.filter((l) => !l.detailTag).map((l) => [l.detailOf, l.pattern])),
    taggedDetailPatterns: layouts.flatMap((l) => (l.detailTag ? [{ contentType: l.detailOf, tag: l.detailTag, pattern: l.pattern }] : [])),
  };
}

/**
 * Find what a Site shows at an address, in this order: a Page at exactly
 * that address; page N of a Page's lists (`<address>/page/N`); an item of a
 * Content type through its Detail layout's URL pattern (such as
 * `/news/{slug}`); the generated /privacy, /cookies and /accessibility
 * pages. Private previews live under `/_preview/<token>`, also with
 * page numbers. Every Page shows inside the Site's live Site frame; a preview
 * of the frame itself shows its Draft around the live home Page.
 */
export async function resolveSitePath(db: Db, site: Site, segments: string[], now: Date): Promise<ResolvedPath | PathRefusal | PathRedirect> {
  const [layouts, frame] = await Promise.all([loadDetailLayouts(db, site.id), loadPublishedFrame(db, site.id)]);
  const routes = detailRoutesOf(layouts);
  const { taggedDetailPatterns } = routes;
  /** A live item's address on this Site, if it has one. */
  async function itemAddress(contentType: ContentType, slug: string) {
    const found = await DETAIL_ITEMS[contentType].find(db, site.artistId, { slug }, now);
    const pattern = found && detailPatternFor(routes, contentType, found.tags);
    return found && pattern ? fillUrlPattern(pattern, { slug, date: found.date }) : null;
  }

  if (segments[0] === PREVIEW_PREFIX) {
    const token = segments[1] ?? "";
    const paged = segments.length === 4 ? splitPagedPath(`/${segments.join("/")}`) : null;
    if (segments.length !== 2 && !paged) return { refused: "preview", reason: "unknown" };
    const preview = await loadPreviewByToken(db, site.id, token, { now });
    if ("refused" in preview) return { refused: "preview", reason: preview.refused };
    // A link made from a Content item's Preview shows that item's Draft; any other Detail layout link, a sample.
    const draftItem = preview.detailOf && preview.itemId ? await DETAIL_ITEMS[preview.detailOf].draft(db, site.artistId, preview.itemId, now) : null;
    const sample = draftItem ?? (preview.detailOf ? await DETAIL_ITEMS[preview.detailOf].sample(
          db,
          site.artistId,
          now,
          preview.detailTag,
          taggedDetailPatterns.filter((t) => t.contentType === preview.detailOf).map((t) => t.tag),
        ) : null);
    // A frame preview shows the frame even when the home Page is set to go without it.
    const page = preview.isFrame
      ? withSiteFrame(preview.page, { ...((await loadPublishedPage(db, site.id, "/")) ?? { title: preview.page.title, components: [] }), hideFrame: false })
      : withSiteFrame(frame, preview.page);
    const booked = preview.isFrame || preview.detailOf ? [] : await bookedTakeovers(db, site.id, now);
    const shownHere = preview.path === "/" ? booked : booked.filter((t) => t.pageId === preview.pageId);
    const previewNote =
      shownHere.length === 0
        ? null
        : `Home takeover booked (UK time): ${shownHere.map(describeTakeover).join("; ")}.${preview.path === "/" ? " Visitors see that Page here instead during that time." : " Visitors see this Page at the home address during that time."}`;
    return {
      page: preview.isFrame ? { ...page, title: preview.page.title } : page,
      previewNote,
      isPreview: true,
      basePath: `/${PREVIEW_PREFIX}/${token}`,
      pageNumber: paged?.pageNumber ?? 1,
      detail: sample,
      ...routes,
      // A preview of the Site frame shows it around the home Page.
      hooks: pageHooks(preview.isFrame ? "/" : preview.path, preview.detailOf),
      served: { kind: "preview", pageId: preview.pageId, itemId: preview.itemId },
    };
  }

  if (segments[0] === DESIGN_PREVIEW_PREFIX) {
    const token = segments[1] ?? "";
    const paged = segments.length === 4 ? splitPagedPath(`/${segments.join("/")}`) : null;
    // `<token>/aim`: the Drafts preview on the refining screen, where parts are clicked to aim at them.
    const aim = segments.length === 3 && segments[2] === "aim";
    // `<token>/path/<address>`: another Page's Draft, for the accessibility check after each step (#213).
    const other = segments.length > 3 && segments[2] === DRAFTS_PAGE_SEGMENT ? `/${segments.slice(3).join("/")}` : null;
    if (segments.length !== 2 && !paged && !aim && !other) return { refused: "preview", reason: "unknown" };
    const preview = await loadDesignPreview(db, site.id, token, now);
    if ("refused" in preview && preview.refused === "unknown") {
      // Not a direction's link: perhaps the refining screen's, showing the Site as its Drafts hold it.
      const drafts = await loadDesignDrafts(db, site.id, token, now, other ?? "/");
      if ("refused" in drafts) return { refused: "preview", reason: drafts.refused };
      return {
        page: withSiteFrame(drafts.frame, drafts.page),
        previewNote: "The Site as its Drafts hold it now, while you refine it with Design with AI, with sample content wherever the Artist has none yet. Visitors don't see this until the Pages and Theme are published.",
        theme: drafts.theme,
        isPreview: true,
        basePath: other ? `/${DESIGN_PREVIEW_PREFIX}/${token}/${DRAFTS_PAGE_SEGMENT}${other}` : `/${DESIGN_PREVIEW_PREFIX}/${token}`,
        pageNumber: paged?.pageNumber ?? 1,
        detail: null,
        ...routes,
        hooks: pageHooks(other ?? "/", null),
        aim,
        served: { kind: "design-drafts", sessionId: drafts.sessionId },
      };
    }
    if ("refused" in preview) return { refused: "preview", reason: preview.refused };
    if (aim || other) return { refused: "preview", reason: "unknown" };
    const home = preview.template.pages.find((p) => p.path === "/");
    const frame = templatePage({ path: "/", title: "Site frame", components: preview.template.frame });
    return {
      page: withSiteFrame(
        frame,
        templatePage(
          home ?? { path: "/", title: "Home", components: [] },
          "Design preview",
          preview.placements.filter((p) => p.path === "/").map((p) => p.mediaId),
        ),
      ),
      previewNote: `A Design direction from Design with AI on the ${preview.template.name} Base template, with sample content wherever the Artist has none yet. Nothing here is on the Site.`,
      theme: preview.theme,
      isPreview: true,
      basePath: `/${DESIGN_PREVIEW_PREFIX}/${token}`,
      pageNumber: paged?.pageNumber ?? 1,
      detail: null,
      ...detailRoutesOf(templateDetailLayouts(preview.template)),
      hooks: pageHooks("/", null),
      served: { kind: "design-preview", directionId: preview.directionId },
    };
  }

  const path = "/" + segments.join("/");
  // A Home takeover shows its Page at the home address while it is booked (CONTEXT.md: Home takeover).
  const takeover = path === "/" ? await takeoverPathAt(db, site.id, now) : null;
  const takenOver = takeover ? await loadPublishedPage(db, site.id, takeover) : null;
  if (takeover && takenOver) {
    // The takeover's own title shows, but whether search engines list the home address stays the home Page's.
    const home = await loadPublishedPage(db, site.id, "/");
    const shown = { ...takenOver, hideFromSearch: home?.hideFromSearch ?? false };
    return { page: withSiteFrame(frame, shown), isPreview: false, basePath: takeover, pageNumber: 1, detail: null, ...routes, hooks: pageHooks(takeover, null), served: { kind: "page" } };
  }
  const exact = await loadPublishedPage(db, site.id, path);
  if (exact) return { page: withSiteFrame(frame, exact), isPreview: false, basePath: path, pageNumber: 1, detail: null, ...routes, hooks: pageHooks(path, null), served: { kind: "page" } };

  const paged = splitPagedPath(path);
  const base = paged && (await loadPublishedPage(db, site.id, paged.basePath));
  if (paged && base) {
    return { page: withSiteFrame(frame, base), isPreview: false, basePath: paged.basePath, pageNumber: paged.pageNumber, detail: null, ...routes, hooks: pageHooks(paged.basePath, null), served: { kind: "page" } };
  }

  for (const layout of layouts) {
    const match = matchUrlPattern(layout.pattern, path);
    const found = match && (await DETAIL_ITEMS[layout.detailOf].find(db, site.artistId, match, now));
    // Each item shows at one address only: the layout its tags choose (src/components/detail-links.ts).
    if (!found || detailPatternFor(routes, layout.detailOf, found.tags) !== layout.pattern) continue;
    return {
      page: withSiteFrame(frame, {
        title: found.title,
        seoTitle: null,
        seoDescription: found.description,
        components: await loadComponents(db, layout.id),
      }),
      isPreview: false,
      basePath: path,
      pageNumber: 1,
      detail: found.detail,
      ...routes,
      hooks: pageHooks(path, layout.detailOf),
      served: { kind: "detail", contentType: layout.detailOf, itemId: found.id },
    };
  }
  // An item's old address, from before its URL name changed: on to where it is now.
  for (const layout of layouts) {
    const match = matchUrlPattern(layout.pattern, path);
    const slug = match && (await currentSlugOf(db, site.artistId, layout.detailOf, match.slug));
    const address = slug && slug !== match.slug ? await itemAddress(layout.detailOf, slug) : null;
    if (address) return { redirect: address };
  }
  // Every Site's privacy notice, cookie page and accessibility statement, unless it has its own Page there.
  const document = legalDocumentAt(path);
  if (document) {
    return {
      page: withSiteFrame(frame, { title: LEGAL_TITLES[document], components: [{ type: "legal-page", props: { document } }] }),
      isPreview: false,
      basePath: path,
      pageNumber: 1,
      detail: null,
      ...routes,
      hooks: pageHooks(path, null),
      served: { kind: "legal", document },
    };
  }
  // The Site's own redirects, such as a previous site's addresses.
  for (const redirect of matchRedirects(await loadRedirectRules(db, site.id), path)) {
    const address = "to" in redirect ? redirect.to : await itemAddress(redirect.item.contentType, redirect.item.slug);
    if (address) return { redirect: address };
  }
  return { refused: "not-found" };
}
