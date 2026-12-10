import { randomUUID } from "node:crypto";
import { and, asc, eq, ne } from "drizzle-orm";
import { isUniqueViolation } from "../db/errors";
import type { Db } from "../db/client";
import { artists, componentInstances, pages, previewLinks, sites, type ContentType, type PageDraft } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { componentRegistry, type ComponentRegistry } from "../components/registry";
import { mediaIdsOf } from "../components/registry";
import { settingsFromForm } from "../components/settings";
import { parseUrlPattern } from "../content/url-pattern";
import { loadArtistMedia, needsAltText } from "../media/media";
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
export type DraftChange = "settings" | "component_added" | "component_changed" | "component_moved" | "component_removed";

/** Why a preview link showed nothing, as logged in `site.preview.refused`. */
export type PreviewRefusal = "unknown" | "expired" | "other-site";

export type PageStatus = "published" | "changed" | "unpublished";
export type SitePage = { id: string; path: string; title: string; status: PageStatus; detailOf: ContentType | null };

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
};

const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HOME_PATH = "/";

/** The Site's Pages by address, with whether each is live, live with unpublished changes, or never published. */
export async function listSitePages(db: Db, actor: Actor, siteId: string): Promise<SitePage[]> {
  await siteForDesign(db, actor, siteId);
  const rows = await db
    .select({ id: pages.id, path: pages.path, title: pages.title, publishedAt: pages.publishedAt, draft: pages.draft, detailOf: pages.detailOf })
    .from(pages)
    .where(eq(pages.siteId, siteId))
    .orderBy(asc(pages.path));
  return rows.map((row) => ({
    id: row.id,
    path: row.draft?.path ?? row.path,
    title: row.draft?.title ?? row.title,
    status: !row.publishedAt ? "unpublished" : row.draft ? "changed" : "published",
    detailOf: row.detailOf,
  }));
}

/** The Site, if the caller may design its Pages. */
export async function siteForDesign(db: Db, actor: Actor, siteId: string) {
  if (!isUuid(siteId)) throw new WorkspaceError("site-not-found");
  const [site] = await db
    .select({ id: sites.id, name: sites.name, subdomain: sites.subdomain, artistId: sites.artistId, artistName: artists.name })
    .from(sites)
    .innerJoin(artists, eq(sites.artistId, artists.id))
    .where(and(eq(sites.id, siteId), eq(artists.workspaceId, actor.workspaceId)));
  if (!site) throw new WorkspaceError("site-not-found");
  await requireOnArtist(db, actor, site.artistId, "edit-design");
  return site;
}

/** Create a Page on a Site. It starts as a Draft only: unpublished, with no Components. */
export async function createPage(db: Db, actor: Actor, siteId: string, input: { title: string; slug: string }) {
  const site = await siteForDesign(db, actor, siteId);
  const title = requireTitle(input.title);
  const path = pathFromSlug(input.slug);
  if (path === HOME_PATH) throw new WorkspaceError("path-invalid", "slug");

  const page = await withPathConflictsRefused(db, async (tx) => {
    await requirePathFree(tx, siteId, path, null);
    const draft: PageDraft = { path, title, seoTitle: null, seoDescription: null, components: [] };
    const [created] = await tx
      .insert(pages)
      .values({ siteId, path, title, draft })
      .onConflictDoNothing({ target: [pages.siteId, pages.path] })
      .returning({ id: pages.id });
    if (!created) throw new WorkspaceError("path-taken");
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
export async function createDetailLayout(db: Db, actor: Actor, siteId: string, contentType: ContentType, options: Options = {}) {
  const site = await siteForDesign(db, actor, siteId);
  const start = DETAIL_LAYOUT_STARTS[contentType];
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
      .where(and(eq(pages.siteId, siteId), eq(pages.detailOf, contentType)));
    if (taken) throw new WorkspaceError("detail-layout-exists");
    await requirePathFree(tx, siteId, start.pattern, null);
    const draft: PageDraft = { path: start.pattern, title: start.title, seoTitle: null, seoDescription: null, components };
    const [created] = await tx
      .insert(pages)
      .values({ siteId, path: start.pattern, title: start.title, detailOf: contentType, draft })
      .returning({ id: pages.id });
    return created;
  }).catch((error) => {
    if (isUniqueViolation(error, "pages_site_detail_unique")) throw new WorkspaceError("detail-layout-exists");
    throw error;
  });
  log.info("page.created", { artistId: site.artistId, siteId, pageId: page.id, detailOf: contentType });
  return page;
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
  };
}

/** The Page as it will look once published, for the private preview. */
export async function loadPreviewPage(db: Db, actor: Actor, pageId: string): Promise<PublishedPage> {
  const { draft } = await editablePage(db, actor, pageId);
  return asPage(draft);
}

function asPage(draft: PageDraft): PublishedPage {
  return {
    title: draft.title,
    seoTitle: draft.seoTitle,
    seoDescription: draft.seoDescription,
    components: draft.components.map(({ type, props }) => ({ type, props })),
  };
}

export async function updatePageSettings(
  db: Db,
  actor: Actor,
  pageId: string,
  input: { title: string; slug: string; seoTitle: string; seoDescription: string },
) {
  await changeDraft(db, actor, pageId, "settings", async (draft, { row, tx }) => {
    const path = row.detailOf ? parseUrlPattern(input.slug) : row.path === HOME_PATH ? homePath(input.slug) : pathFromSlug(input.slug);
    if (!row.detailOf && row.path !== HOME_PATH && path === HOME_PATH) throw new WorkspaceError("path-invalid", "slug");
    await requirePathFree(tx, row.siteId, path, row.id);
    return {
      ...draft,
      path,
      title: requireTitle(input.title),
      seoTitle: optionalText(input.seoTitle, 70, "seoTitle"),
      seoDescription: optionalText(input.seoDescription, 300, "seoDescription"),
    };
  });
}

/** Add a Component of this type, with its default settings, to the end of the Page. */
export async function addComponent(db: Db, actor: Actor, pageId: string, type: string, options: Options = {}) {
  const definition = (options.registry ?? componentRegistry).get(type);
  if (!definition) throw new WorkspaceError("component-type-unknown");
  const defaults = definition.schema.safeParse(structuredClone(definition.defaults));
  if (!defaults.success) throw new Error(`Component "${type}" has defaults its own schema refuses`);
  const id = randomUUID();
  await changeDraft(
    db,
    actor,
    pageId,
    "component_added",
    async (draft, { row }) => {
      // Components that show an item belong only on that Content type's Detail layout.
      if (definition.detailOf && definition.detailOf !== row.detailOf) throw new WorkspaceError("component-not-allowed");
      return { ...draft, components: [...draft.components, { id, type, props: defaults.data }] };
    },
    { componentId: id, type },
  );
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
    if (!result.ok) throw new WorkspaceError("settings-invalid", result.field);
    return {
      ...draft,
      components: draft.components.map((c) => (c.id === componentId ? { ...c, props: result.props } : c)),
    };
  });
}

export async function moveComponent(db: Db, actor: Actor, pageId: string, componentId: string, direction: "up" | "down") {
  await changeDraft(db, actor, pageId, "component_moved", async (draft, { logFields }) => {
    Object.assign(logFields, { componentId, type: findComponent(draft, componentId).type, direction });
    const components = [...draft.components];
    const from = components.findIndex((c) => c.id === componentId);
    const to = direction === "up" ? from - 1 : from + 1;
    if (to < 0 || to >= components.length) return draft;
    [components[from], components[to]] = [components[to], components[from]];
    return { ...draft, components };
  });
}

export async function removeComponent(db: Db, actor: Actor, pageId: string, componentId: string) {
  await changeDraft(db, actor, pageId, "component_removed", async (draft, { logFields }) => {
    Object.assign(logFields, { componentId, type: findComponent(draft, componentId).type });
    return { ...draft, components: draft.components.filter((c) => c.id !== componentId) };
  });
}

/**
 * Make the Draft live: visitors see it from now on, at its (possibly new)
 * address. Preview links for the Page stop working, since what they showed is
 * now either live or gone. Refused while an image on it has no alt text
 * (WCAG 1.1.1): the media library is where that is added.
 */
export async function publishPage(db: Db, actor: Actor, pageId: string, options: Options = {}) {
  const { site } = await pageForDesign(db, actor, pageId);
  const published = await withPathConflictsRefused(db, async (tx) => {
    const row = await lockPage(tx, pageId);
    if (!row.draft) throw new WorkspaceError("nothing-to-publish");
    const draft = row.draft;
    await requireImagesDescribed(tx, site.artistId, draft, options.registry ?? componentRegistry);
    await requirePathFree(tx, row.siteId, draft.path, row.id);
    await tx
      .update(pages)
      .set({
        path: draft.path,
        title: draft.title,
        seoTitle: draft.seoTitle,
        seoDescription: draft.seoDescription,
        publishedAt: new Date(),
        draft: null,
      })
      .where(eq(pages.id, pageId));
    await tx.delete(componentInstances).where(eq(componentInstances.pageId, pageId));
    if (draft.components.length > 0) {
      await tx.insert(componentInstances).values(
        draft.components.map((c, position) => ({ pageId, position, type: c.type, props: c.props })),
      );
    }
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
 * them. A Page never published keeps an empty Draft, so it stays editable.
 */
export async function discardDraft(db: Db, actor: Actor, pageId: string) {
  const { row, site } = await pageForDesign(db, actor, pageId);
  if (!row.draft) return;
  const reset = row.publishedAt
    ? null
    : ({ ...row.draft, components: [] } satisfies PageDraft);
  await db.transaction(async (tx) => {
    await tx.update(pages).set({ draft: reset }).where(eq(pages.id, pageId));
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

/**
 * The Draft a preview link shows, if the token is live and belongs to a Page
 * of this Site; otherwise why not, for the log.
 */
export async function loadPreviewByToken(
  db: Db,
  siteId: string,
  token: string,
  options: { now?: Date } = {},
): Promise<{ page: PublishedPage; pageId: string; detailOf: ContentType | null } | { refused: PreviewRefusal }> {
  if (!token) return { refused: "unknown" };
  const now = options.now ?? new Date();
  const [found] = await db
    .select({ row: pages, expiresAt: previewLinks.expiresAt })
    .from(previewLinks)
    .innerJoin(pages, eq(previewLinks.pageId, pages.id))
    .where(eq(previewLinks.tokenHash, hashToken(token)));
  if (!found) return { refused: "unknown" };
  if (found.row.siteId !== siteId) return { refused: "other-site" };
  if (found.expiresAt <= now) return { refused: "expired" };
  return { page: asPage(found.row.draft ?? (await liveSnapshot(db, found.row))), pageId: found.row.id, detailOf: found.row.detailOf };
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
async function changeDraft(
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

/** The live Page as a Draft, with fresh ids for its Components. */
async function liveSnapshot(db: Db | Tx, row: PageRow): Promise<PageDraft> {
  const live = await db
    .select({ type: componentInstances.type, props: componentInstances.props })
    .from(componentInstances)
    .where(eq(componentInstances.pageId, row.id))
    .orderBy(asc(componentInstances.position));
  return {
    path: row.path,
    title: row.title,
    seoTitle: row.seoTitle,
    seoDescription: row.seoDescription,
    components: live.map((c) => ({ id: randomUUID(), type: c.type, props: c.props as Record<string, unknown> })),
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

/** Every image the Draft shows must say what it shows, or be marked decorative. */
async function requireImagesDescribed(tx: Tx, artistId: string, draft: PageDraft, registry: ComponentRegistry) {
  const ids = mediaIdsOf(draft, registry);
  const used = await loadArtistMedia(tx, artistId, ids);
  if ([...used.values()].some(needsAltText)) throw new WorkspaceError("image-needs-alt");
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
  const title = raw.trim();
  if (!title) throw new WorkspaceError("name-missing", "title");
  if (title.length > 200) throw new WorkspaceError("name-too-long", "title");
  return title;
}

function optionalText(raw: string, max: number, field: string) {
  const text = raw.trim();
  if (!text) return null;
  if (text.length > max) throw new WorkspaceError("seo-too-long", field);
  return text;
}
