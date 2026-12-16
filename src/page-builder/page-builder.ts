import { requireDesignCheckPassed } from "../ai/design-check-gate";
import { randomUUID } from "node:crypto";
import { cache } from "react";
import { searchWhere } from "../db/like";
import type { ListFilter } from "../admin/lists/list-filter";
import { checkFields, checkFieldsAsync, FormProblems, need, type FormProblem } from "@/admin/forms/problems";
import { CHECKS } from "@/admin/forms/rules";
import { countRows, fetchPage, limited, type PageRequest, type Paged } from "@/db/paging";
import { and, asc, eq, inArray, isNotNull, isNull, ne, not, sql } from "drizzle-orm";
import { isUniqueViolation } from "../db/errors";
import type { Db } from "../db/client";
import { artists, componentInstances, pages, previewLinks, sites, type ContentType, type PageDraft } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import type { ComponentDefinition } from "../components/definition";
import { PAGE_CONTENT_TYPE, placeOf } from "../components/page-tree";
import { componentRegistry, type ComponentRegistry } from "../components/registry";
import { mediaIdsOf } from "../components/registry";
import { settingsFromForm } from "../components/settings";
import type { RichTextBlock } from "../components/rich-text";
import { textsOf } from "../components/rich-text-format";
import { refusedHrefs } from "../components/rich-text-links";
import { slugify } from "../content/slugs";
import { normaliseTag } from "../content/tags";
import { parseUrlPattern } from "../content/url-pattern";
import { problemOf, publishProblemsOf, requirePublishable, type PublishRules } from "../content/publish-rules";
import { flaggedWhere, refreshAttention } from "../content/attention-flags";
import { log } from "../observability/log";
import { trimSlashes } from "../routing/paths";
import { hashToken, newToken } from "../security/tokens";
import type { PublishedPage } from "../sites/load-page";

/**
 * The Page builder (CONTEXT.md: Page, Component, Draft). Designers and owners
 * change a Page only through its Draft, which visitors never see, then
 * publish it. Every function checks the caller's role on the Site's Artist.
 * Nothing here knows about particular Component types: they come from the
 * Component registry, so adding one to the library changes nothing here.
 */

type Options = { registry?: ComponentRegistry };
type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** The kinds of change a Draft can take, as logged in `page.draft_saved`. */
export type DraftChange = "settings" | "layout_changed" | "component_added" | "component_changed" | "component_moved" | "component_removed";

/** Why a preview link showed nothing, as logged in `site.preview.refused`. */
export type PreviewRefusal = "unknown" | "expired" | "other-site";

export type PageStatus = "published" | "changed" | "unpublished";
export type SitePage = {
  id: string;
  path: string;
  title: string;
  status: PageStatus;
  detailOf: ContentType | null;
  /** For a News post Detail layout of one tag: that tag. */
  detailTag: string | null;
  isFrame: boolean;
};

/** Content types whose items have tags, so a Site can give a tag its own Detail layout (such as live reviews). */
export const TAGGED_DETAIL_TYPES: readonly ContentType[] = ["news"];

type DraftComponent = PageDraft["components"][number];

/** Where a Component is added: on the Page itself, or in a slot of a layout Component (by its id). */
export type Placement = { parent: string; slot: number } | null;

/** How each Content type's Detail layout starts: its URL pattern, name and Components. */
const DETAIL_LAYOUT_STARTS: Record<ContentType, { pattern: string; title: string; components: string[] }> = {
  news: { pattern: "/news/{slug}", title: "News post", components: ["news-post-header", "news-post-cover", "news-post-body"] },
  gig: { pattern: "/gigs/{slug}", title: "Gig", components: ["gig-header", "gig-support", "gig-setlist", "gig-gallery"] },
  release: {
    pattern: "/releases/{slug}",
    title: "Release",
    components: ["release-header", "release-artwork", "release-links", "release-tracklist", "release-story", "release-credits"],
  },
  "photo-gallery": { pattern: "/photos/{slug}", title: "Photo gallery", components: ["photo-gallery-header", "photo-gallery"] },
  "video-gallery": { pattern: "/videos/{slug}", title: "Video gallery", components: ["video-gallery-header", "video-gallery"] },
  song: { pattern: "/songs/{slug}", title: "Song", components: ["song-header", "song-notes", "song-lyrics", "song-releases"] },
};

const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HOME_PATH = "/";

/** The Site frame's address. Page addresses can't contain "_", so it never clashes, and it is never served. */
export const FRAME_PATH = "/_frame";

/** How a new Site frame starts: a header, the place for each Page's own Components, and a footer. */
const FRAME_START = ["header", PAGE_CONTENT_TYPE, "footer"];

/** The most Components one Page may hold, so a Draft stays a sensible size. */
const MAX_COMPONENTS = 200;

/** The Site's Pages by address, with whether each is live, live with unpublished changes, or never published. */
export async function listSitePages(
  db: Db,
  actor: Actor,
  siteId: string,
  options: { only?: "pages" | "frame-and-layouts"; page?: PageRequest; filter?: ListFilter } = {},
): Promise<Paged<SitePage>> {
  const site = await siteForDesign(db, actor, siteId);
  const filter = options.filter ?? {};
  // Needs attention looks at each live Page's Components and media: stored, and brought up to date first (#155).
  if (filter.status === "attention") await refreshAttention(db, "page", site.artistId, livePageProblems(componentRegistry));
  const plainPage = and(isNull(pages.detailOf), eq(pages.isFrame, false));
  const shownTitle = sql`coalesce(${pages.draft}->>'title', ${pages.title})`;
  const shownPath = sql`coalesce(${pages.draft}->>'path', ${pages.path})`;
  const where = and(
    eq(pages.siteId, siteId),
    options.only === "pages" ? plainPage : options.only === "frame-and-layouts" ? not(plainPage!) : undefined,
    searchWhere(filter.q, shownTitle, shownPath),
    filter.status === "live" ? and(isNotNull(pages.publishedAt), isNull(pages.draft)) : undefined,
    filter.status === "draft" ? isNull(pages.publishedAt) : undefined,
    filter.status === "changed" ? and(isNotNull(pages.publishedAt), isNotNull(pages.draft)) : undefined,
    filter.status === "attention" ? and(isNotNull(pages.publishedAt), flaggedWhere("page", pages.id)) : undefined,
  );
  const order = filter.sort === "title" ? [asc(sql`lower(${shownTitle})`), asc(pages.id)] : [asc(shownPath), asc(pages.id)];
  return fetchPage(options.page, () => countRows(db, pages, where), async (limit, offset) => {
    const rows = await limited(db
      .select({
        id: pages.id,
        path: pages.path,
        title: pages.title,
        publishedAt: pages.publishedAt,
        draft: pages.draft,
        detailOf: pages.detailOf,
        detailTag: pages.detailTag,
        isFrame: pages.isFrame,
      })
      .from(pages)
      .where(where)
      .orderBy(...order)
      .$dynamic(), limit, offset);
    return rows.map((row): SitePage => ({
      id: row.id,
      path: row.draft?.path ?? row.path,
      title: row.draft?.title ?? row.title,
      status: !row.publishedAt ? "unpublished" : row.draft ? "changed" : "published",
      detailOf: row.detailOf,
      detailTag: row.detailTag,
      isFrame: row.isFrame,
    }));
  });
}

/** The Site, if the caller may design its Pages. */
export async function siteForDesign(db: Db, actor: Actor, siteId: string) {
  if (!isUuid(siteId)) throw new WorkspaceError("site-not-found");
  const site = await workspaceSite(db, actor.workspaceId, siteId);
  if (!site) throw new WorkspaceError("site-not-found");
  await requireOnArtist(db, actor, site.artistId, "edit-design");
  return site;
}

// Looked up once per admin page render (#157): the screen and each of its loaders ask for the Site.
const workspaceSite = cache(async (db: Db, workspaceId: string, siteId: string) => {
  const [site] = await db
    .select({ id: sites.id, name: sites.name, subdomain: sites.subdomain, artistId: sites.artistId, artistName: artists.name })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .where(and(eq(sites.id, siteId), eq(artists.workspaceId, workspaceId)));
  return site;
});

/** Create a Page on a Site. It starts as a Draft only: unpublished, with no Components. */
export async function createPage(db: Db, actor: Actor, siteId: string, input: { title: string; slug: string }) {
  const site = await siteForDesign(db, actor, siteId);
  // Every field is checked, so a refused form lists all its problems at once.
  const { title, slug: path } = checkFields({
    title: () => requireTitle(input.title),
    slug: () => {
      const path = pathFromSlug(input.slug);
      if (path === HOME_PATH) throw new WorkspaceError("path-invalid", "slug");
      return path;
    },
  });

  const page = await withPathConflictsRefused(db, async (tx) => {
    await requirePathFree(tx, siteId, path, null);
    const draft: PageDraft = { path, title, seoTitle: null, seoDescription: null, components: [] };
    const [created] = await tx
      .insert(pages)
      .values({ siteId, path, title, draft })
      .onConflictDoNothing({ target: [pages.siteId, pages.path] })
      .returning({ id: pages.id });
    if (!created) throw new WorkspaceError("path-taken", "slug");
    return created;
  });
  log.info("page.created", { artistId: site.artistId, siteId, pageId: page.id, path });
  return page;
}

/**
 * Give the Site its Detail layout for a Content type: a Page built from
 * Components like any other, shown at each item's address under its URL
 * pattern once published. It starts with the Components for the item and the
 * usual pattern (such as /news/{slug}), both of which the Designer can change.
 */
export async function createDetailLayout(
  db: Db,
  actor: Actor,
  siteId: string,
  contentType: ContentType,
  options: Options & { tag?: string } = {},
) {
  const site = await siteForDesign(db, actor, siteId);
  const tag = detailTagFromInput(contentType, options.tag);
  const main = DETAIL_LAYOUT_STARTS[contentType];
  // A tag's layout starts at its own address under the main one, such as /news/reviews/{slug}.
  const start = tag ? { ...main, pattern: main.pattern.replace("{slug}", `${slugify(tag)}/{slug}`), title: `${main.title}: ${tag}` } : main;
  const registry = options.registry ?? componentRegistry;
  const components = start.components.map((type) => {
    const definition = registry.get(type);
    if (!definition) throw new Error(`Detail layout Component "${type}" is not in the library`);
    return { id: randomUUID(), type, props: structuredClone(definition.defaults) };
  });
  const page = await withPathConflictsRefused(db, async (tx) => {
    const [taken] = await tx
      .select({ id: pages.id })
      .from(pages)
      .where(and(eq(pages.siteId, siteId), eq(pages.detailOf, contentType), tag ? eq(pages.detailTag, tag) : isNull(pages.detailTag)));
    if (taken) throw new WorkspaceError("detail-layout-exists");
    await requirePathFree(tx, siteId, start.pattern, null);
    const draft: PageDraft = { path: start.pattern, title: start.title, seoTitle: null, seoDescription: null, components };
    const [created] = await tx
      .insert(pages)
      .values({ siteId, path: start.pattern, title: start.title, detailOf: contentType, detailTag: tag, draft })
      .returning({ id: pages.id });
    return created;
  }).catch((error) => {
    if (isUniqueViolation(error, "pages_site_detail_unique")) throw new WorkspaceError("detail-layout-exists");
    throw error;
  });
  log.info("page.created", { artistId: site.artistId, siteId, pageId: page.id, detailOf: contentType, ...(tag ? { detailTag: tag } : {}) });
  return page;
}

/** A Detail layout's tag as typed: one tag, of a Content type that has tags; null for the main layout. */
function detailTagFromInput(contentType: ContentType, input: string | undefined) {
  const tag = normaliseTag(input ?? "");
  if (!tag) return null;
  if (!TAGGED_DETAIL_TYPES.includes(contentType)) throw new WorkspaceError("detail-tag-not-allowed", "tag");
  if (tag.includes(",") || tag.length > 40) throw new WorkspaceError("detail-tag-invalid", "tag");
  return tag;
}

/**
 * The Site's Site frame (CONTEXT.md: Site frame), made the first time it is
 * asked for: the Components shown around every Page, edited and published
 * like a Page. It starts with a header, the place each Page's own Components
 * go, and a footer; until it is first published, Pages show without them.
 */
export async function openSiteFrame(db: Db, actor: Actor, siteId: string, options: Options = {}) {
  const site = await siteForDesign(db, actor, siteId);
  const registry = options.registry ?? componentRegistry;
  const [existing] = await db.select({ id: pages.id }).from(pages).where(and(eq(pages.siteId, siteId), eq(pages.isFrame, true)));
  if (existing) return existing;
  const draft: PageDraft = { path: FRAME_PATH, title: "Site frame", seoTitle: null, seoDescription: null, components: frameStart(registry) };
  const [created] = await db
    .insert(pages)
    .values({ siteId, path: FRAME_PATH, title: draft.title, isFrame: true, draft })
    .onConflictDoNothing()
    .returning({ id: pages.id });
  if (!created) {
    // Another request made it first.
    const [made] = await db.select({ id: pages.id }).from(pages).where(and(eq(pages.siteId, siteId), eq(pages.isFrame, true)));
    return made;
  }
  log.info("page.created", { artistId: site.artistId, siteId, pageId: created.id, frame: true });
  return created;
}

function frameStart(registry: ComponentRegistry) {
  return FRAME_START.map((type) => {
    const definition = registry.get(type);
    if (!definition) throw new Error(`Site frame Component "${type}" is not in the library`);
    return { id: randomUUID(), type, props: structuredClone(definition.defaults) };
  });
}

/** A Page to put in a Site's Drafts: the Site frame, a Content type's main Detail layout, or a Page at its address. */
export type DraftedPage = { kind: "frame" } | { kind: "detail"; detailOf: ContentType } | { kind: "page" };

/** A Page to put in a Site's Drafts; `wireframe` records the Page wireframe it is from (#301), keeping the layout it had for Undo. */
export type WantedPage = DraftedPage & { path: string; title: string; components: PageDraft["components"]; wireframe?: string };

/** The Page a Site already has for a wanted one: its Site frame, its main Detail layout for the type, or a Page at the same address. */
function pageAlreadyThere(rows: PageRow[], page: WantedPage) {
  return rows.find((row) =>
    page.kind === "frame" ? row.isFrame : page.kind === "detail" ? row.detailOf === page.detailOf && row.detailTag === null : !row.isFrame && row.detailOf === null && row.path === page.path,
  );
}

/** Titles of the Site's Pages whose unpublished changes giving it these Pages would replace. */
function draftsInTheWay(rows: PageRow[], wanted: WantedPage[]) {
  return wanted.flatMap((page) => {
    const existing = pageAlreadyThere(rows, page);
    return existing?.draft ? [existing.draft.title || existing.title] : [];
  });
}

/** Titles of a Site's Pages with unpublished changes that `draftPagesOnSite` would replace with these. */
export async function pagesWithDraftsReplacedBy(db: Db, actor: Actor, siteId: string, wanted: WantedPage[]) {
  await siteForDesign(db, actor, siteId);
  return draftsInTheWay(await db.select().from(pages).where(eq(pages.siteId, siteId)), wanted);
}

/**
 * Give a Site's Drafts these Pages' Components, as the AI site creator does
 * when it builds a Design direction (#210). A Page the Site already has (the
 * same address, its Site frame, or its main Detail layout for the type) gets
 * a new Draft holding them, keeping its own address, title and search
 * settings; any other is added unpublished. Live Pages are never changed,
 * published or deleted, and Pages not listed are left alone. A new Page whose
 * address another Page already uses is skipped. Unpublished changes already on
 * a Page are replaced only with `replaceDrafts`; without it, nothing changes
 * and the Pages in the way are named. Says how many Drafts it changed, made
 * and skipped.
 */
export async function draftPagesOnSite(
  db: Db,
  actor: Actor,
  siteId: string,
  wanted: WantedPage[],
  { replaceDrafts }: { replaceDrafts: boolean },
): Promise<{ draftsInTheWay: string[] } | { changed: number; made: number; skipped: number }> {
  const site = await siteForDesign(db, actor, siteId);
  const result = await db.transaction(async (tx) => {
    // One build at a time per Site, as for address changes.
    await tx.select({ id: sites.id }).from(sites).where(eq(sites.id, siteId)).for("update");
    const rows = await tx.select().from(pages).where(eq(pages.siteId, siteId));
    const inTheWay = draftsInTheWay(rows, wanted);
    if (inTheWay.length > 0 && !replaceDrafts) return { draftsInTheWay: inTheWay };
    const counts = { changed: 0, made: 0, skipped: 0 };
    for (const page of wanted) {
      const existing = pageAlreadyThere(rows, page);
      if (existing) {
        const current = existing.draft ?? (await liveSnapshot(tx, existing));
        const wireframe = page.wireframe === undefined ? {} : { wireframe: page.wireframe, layoutBefore: { wireframe: existing.wireframe, components: current.components } };
        await tx.update(pages).set({ draft: { ...current, components: page.components }, ...wireframe }).where(eq(pages.id, existing.id));
        counts.changed++;
        continue;
      }
      if (rows.some((row) => row.path === page.path || row.draft?.path === page.path)) {
        counts.skipped++;
        continue;
      }
      const draft: PageDraft = { path: page.path, title: page.title, seoTitle: null, seoDescription: null, components: page.components };
      const [made] = await tx
        .insert(pages)
        .values({
          siteId,
          path: page.path,
          title: page.title,
          draft,
          wireframe: page.wireframe ?? null,
          ...(page.kind === "frame" ? { isFrame: true } : page.kind === "detail" ? { detailOf: page.detailOf } : {}),
        })
        .returning();
      rows.push(made);
      counts.made++;
    }
    return counts;
  });
  if ("draftsInTheWay" in result) return result;
  log.info("page.drafts_built", { artistId: site.artistId, siteId, ...result });
  return result;
}

/** A Site Page as its Draft holds it now (or as it is live, where it has no Draft), with the Draft as stored (null: none). */
export type SiteDraft = { pageId: string; path: string; title: string; draft: PageDraft; stored: PageDraft | null };

/**
 * Every Page of a Site as the Designer would see it in the Page builder now,
 * hand edits included, locked until the transaction ends when `tx` is one:
 * for the AI site creator's refining steps (#211).
 */
export async function siteDrafts(db: Db | Tx, siteId: string, options: { lock?: boolean } = {}): Promise<SiteDraft[]> {
  const query = db.select().from(pages).where(eq(pages.siteId, siteId)).orderBy(asc(pages.path));
  const rows = options.lock ? await query.for("update") : await query;
  return Promise.all(
    rows.map(async (row) => {
      const draft = row.draft ?? (await liveSnapshot(db, row));
      return { pageId: row.id, path: row.isFrame ? FRAME_PATH : draft.path, title: draft.title, draft, stored: row.draft };
    }),
  );
}

/**
 * Put these Drafts on a Site's Pages (null takes a Page's Draft away, leaving
 * it as it is live). Live Pages are not changed. For Design steps and their
 * Undo; a Page no longer on the Site is passed over.
 */
export async function setSiteDrafts(tx: Db | Tx, siteId: string, drafts: { pageId: string; draft: PageDraft | null }[]) {
  for (const { pageId, draft } of drafts) {
    await tx.update(pages).set({ draft }).where(and(eq(pages.id, pageId), eq(pages.siteId, siteId)));
  }
}

/** A Page as its editor sees it: the Draft if there is one, else the live Page. */
export async function editablePage(db: Db, actor: Actor, pageId: string) {
  const { row, site } = await pageForDesign(db, actor, pageId);
  return {
    id: row.id,
    site,
    draft: row.draft ?? (await liveSnapshot(db, row)),
    hasDraft: row.draft !== null,
    isPublished: row.publishedAt !== null,
    isHome: row.path === HOME_PATH,
    detailOf: row.detailOf,
    detailTag: row.detailTag,
    isFrame: row.isFrame,
  };
}

/** The Page as it will look once published, for the private preview. */
export async function loadPreviewPage(db: Db, actor: Actor, pageId: string): Promise<PublishedPage> {
  const { draft } = await editablePage(db, actor, pageId);
  return asPage(draft);
}

/** A Draft as the Site shows a Page. */
export function asPage(draft: PageDraft): PublishedPage {
  return { title: draft.title, seoTitle: draft.seoTitle, seoDescription: draft.seoDescription, hideFromSearch: draft.hideFromSearch ?? false, hideFrame: draft.hideFrame ?? false, components: placedComponents(draft) };
}

/**
 * Put a Draft's Components live on a Page that has none. Each keeps its
 * Draft id from one publish to the next, so a form a visitor has open still names it.
 */
export async function insertLiveComponents(tx: Tx, pageId: string, draft: PageDraft) {
  if (draft.components.length === 0) return;
  await tx.insert(componentInstances).values(
    placedComponents(draft).map((c, position) => ({
      id: draft.components[position].id,
      pageId,
      position,
      type: c.type,
      props: c.props,
      parentPosition: c.parent,
      slot: c.slot,
    })),
  );
}

/** The Draft's Components as a Page holds them: each naming its parent by place in the list, not by id. */
export function placedComponents(draft: PageDraft) {
  const positions = new Map(draft.components.map((c, i) => [c.id, i]));
  return draft.components.map(({ type, props, parent, slot }) => {
    const at = parent ? positions.get(parent) : undefined;
    return { type, props, parent: at ?? null, slot: at === undefined ? 0 : (slot ?? 0) };
  });
}

export async function updatePageSettings(
  db: Db,
  actor: Actor,
  pageId: string,
  input: { title: string; slug: string; seoTitle: string; seoDescription: string; hideFromSearch?: boolean; hideFrame?: boolean },
) {
  await changeDraft(db, actor, pageId, "settings", async (draft, { row, tx }) => {
    if (row.isFrame) throw new WorkspaceError("frame-has-no-settings");
    // Every field is checked, so a refused form lists all its problems at once.
    const fields = await checkFieldsAsync({
      title: () => requireTitle(input.title),
      slug: async () => {
        const path = row.detailOf ? parseUrlPattern(input.slug, { contentType: row.detailOf }) : row.path === HOME_PATH ? homePath(input.slug) : pathFromSlug(input.slug);
        if (!row.detailOf && row.path !== HOME_PATH && path === HOME_PATH) throw new WorkspaceError("path-invalid", "slug");
        await requirePathFree(tx, row.siteId, path, row.id);
        return path;
      },
      seoTitle: () => need(CHECKS.seoTitle(input.seoTitle), "seoTitle") || null,
      seoDescription: () => need(CHECKS.seoDescription(input.seoDescription), "seoDescription") || null,
    });
    const { slug: path, ...rest } = fields;
    // Detail layouts always show in the Site frame.
    return { ...draft, ...rest, path, hideFromSearch: input.hideFromSearch ?? false, hideFrame: !row.detailOf && (input.hideFrame ?? false) };
  });
}

/**
 * Add a Component of this type, with its default settings, at the end of the
 * Page, or of a slot of a layout Component (`into`). Only layout Components
 * hold others: a section holds Columns and the rest, Columns hold no layout
 * Components. Site chrome goes only on the Site frame, once each.
 */
export async function addComponent(
  db: Db,
  actor: Actor,
  pageId: string,
  type: string,
  options: Options & { into?: Placement } = {},
) {
  const registry = options.registry ?? componentRegistry;
  const definition = registry.get(type);
  if (!definition) throw new WorkspaceError("component-type-unknown");
  const defaults = definition.schema.safeParse(structuredClone(definition.defaults));
  if (!defaults.success) throw new Error(`Component "${type}" has defaults its own schema refuses`);
  const id = randomUUID();
  const into = options.into ?? null;
  await changeDraft(
    db,
    actor,
    pageId,
    "component_added",
    async (draft, { row }) => {
      // Components that show an item belong only on that Content type's Detail layout.
      if (definition.detailOf && definition.detailOf !== row.detailOf) throw new WorkspaceError("component-not-allowed");
      if (definition.frame === "fixed") throw new WorkspaceError("component-fixed");
      if (definition.frame && !row.isFrame) throw new WorkspaceError("component-frame-only");
      if (definition.frame && draft.components.some((c) => c.type === type)) throw new WorkspaceError("component-once");
      if (draft.components.length >= MAX_COMPONENTS) throw new WorkspaceError("page-full");
      if (into) requireRoomInside(draft, into, definition, registry);
      const placed: DraftComponent = { id, type, props: defaults.data, ...(into ? { parent: into.parent, slot: into.slot } : {}) };
      return { ...draft, components: [...draft.components, placed] };
    },
    { componentId: id, type, ...(into ? { parentId: into.parent, slot: String(into.slot) } : {}) },
  );
  return id;
}

/** A Component of this kind may go in this slot of this layout Component. */
function requireRoomInside(draft: PageDraft, into: { parent: string; slot: number }, definition: ComponentDefinition, registry: ComponentRegistry) {
  const holder = draft.components.find((c) => c.id === into.parent);
  if (!holder) throw new WorkspaceError("component-not-found");
  const holderDefinition = registry.get(holder.type);
  const container = holderDefinition?.container;
  if (!container || holderDefinition.frame) throw new WorkspaceError("component-not-a-layout");
  if (definition.frame) throw new WorkspaceError("component-frame-only");
  // One level of layouts inside another at most: a section may hold Columns, Columns hold none.
  if (definition.container && (!container.holdsLayouts || definition.container.holdsLayouts)) {
    throw new WorkspaceError("layout-not-allowed-here");
  }
  const parsed = holderDefinition.schema.safeParse(holder.props);
  const slots = parsed.success ? container.slots(parsed.data) : 1;
  if (!Number.isInteger(into.slot) || into.slot < 0 || into.slot >= slots) throw new WorkspaceError("slot-not-found");
}

/** Save one Component's settings from its settings form, validated against its schema. */
export async function updateComponent(
  db: Db,
  actor: Actor,
  pageId: string,
  componentId: string,
  form: FormData,
  options: Options = {},
) {
  await changeDraft(db, actor, pageId, "component_changed", async (draft, { logFields }) => {
    const placed = findComponent(draft, componentId);
    Object.assign(logFields, { componentId, type: placed.type });
    const definition = (options.registry ?? componentRegistry).get(placed.type);
    if (!definition) throw new WorkspaceError("component-type-unknown");
    const result = settingsFromForm(definition, form);
    if (!result.ok) throw new FormProblems(result.fields.map((field) => ({ field, code: "settings-invalid" })));
    const badLink = refusedLinkField(definition, result.props);
    if (badLink) throw new WorkspaceError("rich-text-link-invalid", badLink);
    return {
      ...draft,
      components: draft.components.map((c) => (c.id === componentId ? { ...c, props: result.props } : c)),
    };
  });
}

/**
 * Move a Component among those beside it as the Page shows them (on the Page
 * itself, or in the same slot of a layout Component): one place up or down,
 * or to a place counted from 0 (as dragging does).
 */
export async function moveComponent(db: Db, actor: Actor, pageId: string, componentId: string, to: "up" | "down" | number) {
  await changeDraft(db, actor, pageId, "component_moved", async (draft, { logFields }) => {
    Object.assign(logFields, { componentId, type: findComponent(draft, componentId).type, ...(typeof to === "number" ? { position: to } : { direction: to }) });
    const components = draft.components;
    const from = components.findIndex((c) => c.id === componentId);
    const { siblings, parent, slot } = placeOf(placedComponents(draft), componentRegistry, from);
    const at = siblings.indexOf(from);
    const target = to === "up" ? at - 1 : to === "down" ? at + 1 : to;
    if (!Number.isInteger(target) || target < 0 || target >= siblings.length || target === at) return draft;
    // Each keeps the place it shows in (such as the last column, for one saved in a column since removed).
    const place = (c: DraftComponent): DraftComponent => {
      const { parent: _parent, slot: _slot, ...rest } = c;
      return parent === null ? rest : { ...rest, parent: components[parent].id, slot };
    };
    // Reorder them as shown, then lay all of them back into the list positions they held between them.
    const order = siblings.filter((i) => i !== from);
    order.splice(target, 0, from);
    const spots = [...siblings].sort((x, y) => x - y);
    const moved = [...components];
    order.forEach((original, k) => (moved[spots[k]] = place(components[original])));
    return { ...draft, components: moved };
  });
}

export async function removeComponent(db: Db, actor: Actor, pageId: string, componentId: string) {
  await changeDraft(db, actor, pageId, "component_removed", async (draft, { logFields }) => {
    const placed = findComponent(draft, componentId);
    Object.assign(logFields, { componentId, type: placed.type });
    if (placed.type === PAGE_CONTENT_TYPE) throw new WorkspaceError("component-fixed");
    // A layout Component goes with everything in it.
    const removed = new Set([componentId]);
    for (let grew = true; grew; ) {
      grew = false;
      for (const c of draft.components) {
        if (c.parent && removed.has(c.parent) && !removed.has(c.id)) {
          removed.add(c.id);
          grew = true;
        }
      }
    }
    if (removed.size > 1) logFields.removedInside = String(removed.size - 1);
    return { ...draft, components: draft.components.filter((c) => !removed.has(c.id)) };
  });
}

/**
 * Make the Draft live: visitors see it from now on, at its (possibly new)
 * address. Preview links for the Page stop working, since what they showed is
 * now either live or gone. Refused while an image on it has no alt text
 * (WCAG 1.1.1): the media library is where that is added; and, on a Site
 * designed with AI, while the Page fails the design's accessibility check.
 */
export async function publishPage(db: Db, actor: Actor, pageId: string, options: Options = {}) {
  const { site } = await pageForDesign(db, actor, pageId);
  const published = await withPathConflictsRefused(db, async (tx) => {
    const row = await lockPage(tx, pageId);
    if (!row.draft) throw new WorkspaceError("nothing-to-publish");
    const draft = row.draft;
    await requirePublishable(tx, site.artistId, pageRules(options.registry ?? componentRegistry), draft);
    // A design from Design with AI goes live only once it passes the accessibility check (#213).
    await requireDesignCheckPassed(tx as unknown as Db, row.siteId, row.isFrame ? "site" : { path: draft.path });
    await requirePathFree(tx, row.siteId, draft.path, row.id);
    await tx
      .update(pages)
      .set({
        path: draft.path,
        title: draft.title,
        seoTitle: draft.seoTitle,
        seoDescription: draft.seoDescription,
        hideFromSearch: draft.hideFromSearch ?? false,
        hideFrame: draft.hideFrame ?? false,
        publishedAt: new Date(),
        draft: null,
      })
      .where(eq(pages.id, pageId));
    await tx.delete(componentInstances).where(eq(componentInstances.pageId, pageId));
    await insertLiveComponents(tx, pageId, draft);
    await tx.delete(previewLinks).where(eq(previewLinks.pageId, pageId));
    return draft;
  });
  log.info("page.published", {
    artistId: site.artistId,
    siteId: site.id,
    pageId,
    path: published.path,
    components: published.components.length,
  });
}

/**
 * Throw away unpublished changes, and stop the Page's preview links showing
 * them. A Page never published keeps an empty Draft, so it stays editable
 * (a Site frame, its starting header, Page content and footer).
 */
export async function discardDraft(db: Db, actor: Actor, pageId: string) {
  const { row, site } = await pageForDesign(db, actor, pageId);
  if (!row.draft) return;
  // A Site frame never published goes back to how it starts.
  const reset = row.publishedAt
    ? null
    : ({ ...row.draft, components: row.isFrame ? frameStart(componentRegistry) : [] } satisfies PageDraft);
  await db.transaction(async (tx) => {
    // A Page wireframe tried in the Draft (#299) goes with it: which one the live Page uses isn't known, and there is nothing to undo.
    const swapped = row.layoutBefore ? { wireframe: null, layoutBefore: null } : {};
    await tx.update(pages).set({ draft: reset, ...swapped }).where(eq(pages.id, pageId));
    await tx.delete(previewLinks).where(eq(previewLinks.pageId, pageId));
  });
  log.info("page.draft_discarded", { artistId: site.artistId, siteId: site.id, pageId });
}

/** How long a private preview link works for. */
export const PREVIEW_LINK_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * A private link token that shows this Page's Draft on its Site. Anyone with
 * the link sees the preview, so it can go to the Artist for approval. It
 * follows the Draft as it changes, and stops working after a week or when the
 * Page is published or its changes are discarded.
 */
export async function createPreviewLink(db: Db, actor: Actor, pageId: string, options: { now?: Date } = {}) {
  const { site } = await pageForDesign(db, actor, pageId);
  const now = options.now ?? new Date();
  const token = newToken();
  await db.insert(previewLinks).values({
    pageId,
    tokenHash: hashToken(token),
    createdBy: actor.id,
    expiresAt: new Date(now.getTime() + PREVIEW_LINK_LIFETIME_MS),
  });
  log.info("page.preview_link_created", { artistId: site.artistId, siteId: site.id, pageId });
  return token;
}

/** What a preview link shows: the Page's Draft (or live version), at the address the Draft gives it. */
export type PreviewedPage = {
  page: PublishedPage;
  pageId: string;
  /** Its address as the Draft has it (a Detail layout's: its URL pattern). */
  path: string;
  detailOf: ContentType | null;
  detailTag: string | null;
  isFrame: boolean;
  /** For a Detail layout's link made from a Content item's Preview: that item, whose Draft it shows. */
  itemId: string | null;
};

/**
 * The Draft a preview link shows, if the token is live and belongs to a Page
 * of this Site; otherwise why not, for the log.
 */
export async function loadPreviewByToken(
  db: Db,
  siteId: string,
  token: string,
  options: { now?: Date } = {},
): Promise<PreviewedPage | { refused: PreviewRefusal }> {
  if (!token) return { refused: "unknown" };
  const now = options.now ?? new Date();
  const [found] = await db
    .select({ row: pages, expiresAt: previewLinks.expiresAt, itemId: previewLinks.itemId })
    .from(previewLinks)
    .innerJoin(pages, eq(previewLinks.pageId, pages.id))
    .where(eq(previewLinks.tokenHash, hashToken(token)));
  if (!found) return { refused: "unknown" };
  if (found.row.siteId !== siteId) return { refused: "other-site" };
  if (found.expiresAt <= now) return { refused: "expired" };
  return { page: asPage(found.row.draft ?? (await liveSnapshot(db, found.row))), pageId: found.row.id, path: found.row.draft?.path ?? found.row.path, detailOf: found.row.detailOf, detailTag: found.row.detailTag, isFrame: found.row.isFrame, itemId: found.itemId };
}

async function pageForDesign(db: Db, actor: Actor, pageId: string) {
  if (!isUuid(pageId)) throw new WorkspaceError("page-not-found");
  const [found] = await db
    .select({ row: pages, workspaceId: artists.workspaceId, siteId: sites.id })
    .from(pages)
    .innerJoin(sites, eq(pages.siteId, sites.id))
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .where(and(eq(pages.id, pageId), eq(artists.workspaceId, actor.workspaceId)));
  if (!found) throw new WorkspaceError("page-not-found");
  const site = await siteForDesign(db, actor, found.siteId);
  return { row: found.row, site };
}

type PageRow = typeof pages.$inferSelect;

type LogFields = Record<string, string>;

/**
 * Change a Page's Draft in one transaction, starting it from the live Page if
 * there is none, so concurrent edits can't lose each other. A Page never
 * published has no live version, so its address and title follow the Draft:
 * that frees an address it no longer uses. `edit` may add fields to the log.
 */
export async function changeDraft(
  db: Db,
  actor: Actor,
  pageId: string,
  change: DraftChange,
  edit: (draft: PageDraft, context: { row: PageRow; tx: Tx; logFields: LogFields }) => Promise<PageDraft>,
  logFields: LogFields = {},
) {
  const { site } = await pageForDesign(db, actor, pageId);
  await withPathConflictsRefused(db, async (tx) => {
    const row = await lockPage(tx, pageId);
    const current = row.draft ?? (await liveSnapshot(tx, row));
    const next = await edit(current, { row, tx, logFields });
    const unpublished = row.publishedAt ? {} : { path: next.path, title: next.title };
    await tx.update(pages).set({ draft: next, ...unpublished }).where(eq(pages.id, pageId));
  });
  log.info("page.draft_saved", { artistId: site.artistId, siteId: site.id, pageId, change, ...logFields });
}

/**
 * Run a transaction that may claim a Page address. Two of them racing for the
 * same address can both pass `requirePathFree`; the loser hits the database's
 * unique index, which is refused like any other taken address.
 */
async function withPathConflictsRefused<T>(db: Db, work: (tx: Tx) => Promise<T>): Promise<T> {
  try {
    return await db.transaction(work);
  } catch (error) {
    if (isUniqueViolation(error, "pages_site_path_unique")) throw new WorkspaceError("path-taken", "slug");
    throw error;
  }
}

async function lockPage(tx: Tx, pageId: string) {
  const [row] = await tx.select().from(pages).where(eq(pages.id, pageId)).for("update");
  if (!row) throw new WorkspaceError("page-not-found");
  return row;
}

/** The live Page as a Draft. */
async function liveSnapshot(db: Db | Tx, row: PageRow): Promise<PageDraft> {
  const live = await liveComponentsOf(db, [row.id]);
  return snapshotOf(row, live);
}

type LiveComponent = { id: string; pageId: string; type: string; props: unknown; parent: number | null; slot: number };

/** The live Components of these Pages, each Page's in order. */
function liveComponentsOf(db: Pick<Db, "select">, pageIds: string[]): Promise<LiveComponent[]> {
  return db
    .select({
      id: componentInstances.id,
      pageId: componentInstances.pageId,
      type: componentInstances.type,
      props: componentInstances.props,
      parent: componentInstances.parentPosition,
      slot: componentInstances.slot,
    })
    .from(componentInstances)
    .where(inArray(componentInstances.pageId, pageIds))
    .orderBy(asc(componentInstances.position));
}

function snapshotOf(row: PageRow, components: LiveComponent[]): PageDraft {
  const live = components.filter((c) => c.pageId === row.id);
  // Each live Component keeps its row's id, so the builder screen can name one before the Draft exists.
  const ids = live.map((c) => c.id);
  return {
    path: row.path,
    title: row.title,
    seoTitle: row.seoTitle,
    seoDescription: row.seoDescription,
    hideFromSearch: row.hideFromSearch,
    hideFrame: row.hideFrame,
    components: live.map((c, i) => ({
      id: ids[i],
      type: c.type,
      props: c.props as Record<string, unknown>,
      ...(c.parent !== null && ids[c.parent] ? { parent: ids[c.parent], slot: c.slot } : {}),
    })),
  };
}

/**
 * No other Page of the Site may use this path, live or in its Draft. Locks the
 * Site row first, so address changes on one Site happen one at a time and two
 * Drafts can't claim the same address at once.
 */
async function requirePathFree(tx: Tx, siteId: string, path: string, exceptPageId: string | null) {
  await tx.select({ id: sites.id }).from(sites).where(eq(sites.id, siteId)).for("update");
  const others = await tx
    .select({ path: pages.path, draft: pages.draft })
    .from(pages)
    .where(exceptPageId ? and(eq(pages.siteId, siteId), ne(pages.id, exceptPageId)) : eq(pages.siteId, siteId));
  if (others.some((p) => p.path === path || p.draft?.path === path)) throw new WorkspaceError("path-taken", "slug");
}

/**
 * What a Page needs before it can be published (#121): its title and search texts within their limits,
 * and every image it shows described (or decorative) and tagged. An empty search description is a
 * warning on the Page settings, not a refusal.
 */
export function pageRules(registry: ComponentRegistry): PublishRules<PageDraft> {
  return {
    check: (draft) => [
      ...problemOf("title", CHECKS.title(draft.title)),
      ...problemOf("seoTitle", CHECKS.seoTitle(draft.seoTitle ?? "")),
      ...problemOf("seoDescription", CHECKS.seoDescription(draft.seoDescription ?? "")),
    ],
    media: (draft) => [{ field: "", ids: mediaIdsOf(draft, registry) }],
  };
}

/**
 * Which of these live Pages of the Site break the publish rules (moved across from an old site, or
 * published before the rules), with what each lacks. They stay live; the rules apply when next published.
 */
export async function pagesNeedingAttention(db: Db, actor: Actor, siteId: string, pageIds: string[], registry: ComponentRegistry = componentRegistry) {
  const site = await siteForDesign(db, actor, siteId);
  const ids = pageIds.filter(isUuid);
  if (ids.length === 0) return new Map<string, FormProblem[]>();
  return livePageProblems(registry)(db, site.artistId, ids, site.id);
}

/** What each live Page of the Artist's Sites (of `ids`, of one Site, when given) lacks, by id. */
function livePageProblems(registry: ComponentRegistry) {
  return async (db: Pick<Db, "select">, artistId: string, ids?: string[], siteId?: string) => {
    const rows = (
      await db
        .select({ page: pages })
        .from(pages)
        .innerJoin(sites, eq(sites.id, pages.siteId))
        .where(and(eq(sites.artistId, artistId), siteId ? eq(pages.siteId, siteId) : undefined, isNotNull(pages.publishedAt), ids ? inArray(pages.id, ids) : undefined))
    ).map((row) => row.page);
    const live = rows.length > 0 ? await liveComponentsOf(db, rows.map((row) => row.id)) : [];
    return publishProblemsOf(db, artistId, pageRules(registry), rows.map((row) => ({ id: row.id, draft: snapshotOf(row, live) })));
  };
}

function findComponent(draft: PageDraft, componentId: string) {
  const placed = draft.components.find((c) => c.id === componentId);
  if (!placed) throw new WorkspaceError("component-not-found");
  return placed;
}

/** "Tour" → "/tour"; "/news/archive/" → "/news/archive". */
function pathFromSlug(slug: string) {
  const parts = trimSlashes(slug).toLowerCase().split("/");
  if (!parts.every((p) => SEGMENT.test(p))) throw new WorkspaceError("path-invalid", "slug");
  const path = "/" + parts.join("/");
  if (path.length > 200) throw new WorkspaceError("path-invalid", "slug");
  return path;
}

function homePath(slug: string) {
  if (trimSlashes(slug) !== "") throw new WorkspaceError("home-path-fixed", "slug");
  return HOME_PATH;
}

function requireTitle(raw: string) {
  return need(CHECKS.title(raw), "title");
}

/** The first rich-text setting with a link to an address Sites refuse, checked on save only (stored text that predates links still shows, its links as typed). */
function refusedLinkField(definition: ComponentDefinition, props: Record<string, unknown>): string | undefined {
  return definition.fields.find(
    (field) => field.kind === "rich-text" && ((props[field.name] ?? []) as RichTextBlock[]).some((block) => textsOf(block).some((text) => refusedHrefs(text).length > 0)),
  )?.name;
}
