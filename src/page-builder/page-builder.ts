import { randomUUID } from "node:crypto";
import { and, asc, eq, gt, ne } from "drizzle-orm";
import type { Db } from "../db/client";
import { artists, componentInstances, pages, previewLinks, sites, type PageDraft } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { componentRegistry, type ComponentRegistry } from "../components/registry";
import { settingsFromForm } from "../components/settings";
import { log } from "../observability/log";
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

export type PageStatus = "published" | "changed" | "unpublished";
export type SitePage = { id: string; path: string; title: string; status: PageStatus };

const SEGMENT = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const HOME_PATH = "/";

/** The Site's Pages by address, with whether each is live, live with unpublished changes, or never published. */
export async function listSitePages(db: Db, actor: Actor, siteId: string): Promise<SitePage[]> {
  await siteForDesign(db, actor, siteId);
  const rows = await db
    .select({ id: pages.id, path: pages.path, title: pages.title, publishedAt: pages.publishedAt, draft: pages.draft })
    .from(pages)
    .where(eq(pages.siteId, siteId))
    .orderBy(asc(pages.path));
  return rows.map((row) => ({
    id: row.id,
    path: row.draft?.path ?? row.path,
    title: row.draft?.title ?? row.title,
    status: !row.publishedAt ? "unpublished" : row.draft ? "changed" : "published",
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
  if (path === HOME_PATH) throw new WorkspaceError("path-invalid");

  const page = await db.transaction(async (tx) => {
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
    const path = row.path === HOME_PATH ? homePath(input.slug) : pathFromSlug(input.slug);
    if (row.path !== HOME_PATH && path === HOME_PATH) throw new WorkspaceError("path-invalid");
    await requirePathFree(tx, row.siteId, path, row.id);
    return {
      ...draft,
      path,
      title: requireTitle(input.title),
      seoTitle: optionalText(input.seoTitle, 70),
      seoDescription: optionalText(input.seoDescription, 300),
    };
  });
}

/** Add a Component of this type, with its default settings, to the end of the Page. */
export async function addComponent(db: Db, actor: Actor, pageId: string, type: string, options: Options = {}) {
  const definition = (options.registry ?? componentRegistry).get(type);
  if (!definition) throw new WorkspaceError("component-type-unknown");
  await changeDraft(db, actor, pageId, "component_added", async (draft) => ({
    ...draft,
    components: [...draft.components, { id: randomUUID(), type, props: structuredClone(definition.defaults) }],
  }));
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
  await changeDraft(db, actor, pageId, "component_changed", async (draft) => {
    const placed = findComponent(draft, componentId);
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
  await changeDraft(db, actor, pageId, "component_moved", async (draft) => {
    findComponent(draft, componentId);
    const components = [...draft.components];
    const from = components.findIndex((c) => c.id === componentId);
    const to = direction === "up" ? from - 1 : from + 1;
    if (to < 0 || to >= components.length) return draft;
    [components[from], components[to]] = [components[to], components[from]];
    return { ...draft, components };
  });
}

export async function removeComponent(db: Db, actor: Actor, pageId: string, componentId: string) {
  await changeDraft(db, actor, pageId, "component_removed", async (draft) => {
    findComponent(draft, componentId);
    return { ...draft, components: draft.components.filter((c) => c.id !== componentId) };
  });
}

/** Make the Draft live: visitors see it from now on, at its (possibly new) address. */
export async function publishPage(db: Db, actor: Actor, pageId: string) {
  const { site } = await pageForDesign(db, actor, pageId);
  const published = await db.transaction(async (tx) => {
    const row = await lockPage(tx, pageId);
    if (!row.draft) throw new WorkspaceError("nothing-to-publish");
    const draft = row.draft;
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

/** Throw away unpublished changes. A Page never published keeps an empty Draft, so it stays editable. */
export async function discardDraft(db: Db, actor: Actor, pageId: string) {
  const { row, site } = await pageForDesign(db, actor, pageId);
  if (!row.draft) return;
  const reset = row.publishedAt
    ? null
    : ({ ...row.draft, components: [] } satisfies PageDraft);
  await db.update(pages).set({ draft: reset }).where(eq(pages.id, pageId));
  log.info("page.draft_discarded", { artistId: site.artistId, siteId: site.id, pageId });
}

/** How long a private preview link works for. */
export const PREVIEW_LINK_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * A private link token that shows this Page's Draft on its Site. Anyone with
 * the link sees the preview, so it can go to the Artist for approval; it
 * expires after a week.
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

/** The Draft a preview link shows, if the token is live and belongs to a Page of this Site. */
export async function loadPreviewByToken(
  db: Db,
  siteId: string,
  token: string,
  options: { now?: Date } = {},
): Promise<PublishedPage | null> {
  if (!token) return null;
  const now = options.now ?? new Date();
  const [found] = await db
    .select({ row: pages })
    .from(previewLinks)
    .innerJoin(pages, eq(previewLinks.pageId, pages.id))
    .where(and(eq(previewLinks.tokenHash, hashToken(token)), eq(pages.siteId, siteId), gt(previewLinks.expiresAt, now)));
  if (!found) return null;
  return asPage(found.row.draft ?? (await liveSnapshot(db, found.row)));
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

/**
 * Change a Page's Draft in one transaction, starting it from the live Page if
 * there is none, so concurrent edits can't lose each other.
 */
async function changeDraft(
  db: Db,
  actor: Actor,
  pageId: string,
  change: string,
  edit: (draft: PageDraft, context: { row: PageRow; tx: Tx }) => Promise<PageDraft>,
) {
  const { site } = await pageForDesign(db, actor, pageId);
  await db.transaction(async (tx) => {
    const row = await lockPage(tx, pageId);
    const current = row.draft ?? (await liveSnapshot(tx, row));
    const next = await edit(current, { row, tx });
    await tx.update(pages).set({ draft: next }).where(eq(pages.id, pageId));
  });
  log.info("page.draft_saved", { artistId: site.artistId, siteId: site.id, pageId, change });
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

/** No other Page of the Site may use this path, live or in its Draft. */
async function requirePathFree(tx: Tx, siteId: string, path: string, exceptPageId: string | null) {
  const others = await tx
    .select({ path: pages.path, draft: pages.draft })
    .from(pages)
    .where(exceptPageId ? and(eq(pages.siteId, siteId), ne(pages.id, exceptPageId)) : eq(pages.siteId, siteId));
  if (others.some((p) => p.path === path || p.draft?.path === path)) throw new WorkspaceError("path-taken");
}

function findComponent(draft: PageDraft, componentId: string) {
  const placed = draft.components.find((c) => c.id === componentId);
  if (!placed) throw new WorkspaceError("component-not-found");
  return placed;
}

/** "Tour" → "/tour"; "/news/archive/" → "/news/archive". */
function pathFromSlug(slug: string) {
  const parts = slug.trim().toLowerCase().replace(/^\/+|\/+$/g, "").split("/");
  if (parts.length === 0 || !parts.every((p) => SEGMENT.test(p))) throw new WorkspaceError("path-invalid");
  const path = "/" + parts.join("/");
  if (path.length > 200) throw new WorkspaceError("path-invalid");
  return path;
}

function homePath(slug: string) {
  if (slug.trim().replace(/^\/+|\/+$/g, "") !== "") throw new WorkspaceError("home-path-fixed");
  return HOME_PATH;
}

function requireTitle(raw: string) {
  const title = raw.trim();
  if (!title) throw new WorkspaceError("name-missing");
  if (title.length > 200) throw new WorkspaceError("name-too-long");
  return title;
}

function optionalText(raw: string, max: number) {
  const text = raw.trim();
  if (!text) return null;
  if (text.length > max) throw new WorkspaceError("seo-too-long");
  return text;
}
