import { eq, max } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import { checkDesign, type DesignCheckRun } from "../ai/design-checks";
import { componentRegistry, type ComponentRegistry } from "../components/registry";
import type { Db } from "../db/client";
import { designSessions, media, pages, sites, siteWizardDirections, siteWizards, themeVersions, type ContentType, type DesignCheck, type PageDraft } from "../db/schema";
import { newMediaRow } from "../media/media";
import { mediaStorage, type MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import { draftPagesOnSite, FRAME_PATH, pagesWithDraftsReplacedBy, siteDrafts, siteForDesign, type SiteDraft, type WantedPage } from "../page-builder/page-builder";
import { LEGAL_PATHS } from "../sites/legal-documents";
import { matchRedirects, parseRedirects } from "../sites/redirects";
import { NOT_FOUND_PATH } from "../sites/resolve-path";
import { WIREFRAME_TOKENS } from "../themes/tokens";
import { componentsOf } from "../wireframes/component-specs";
import { wireframeOf, withPageTitle } from "../wireframes/page-layouts";
import type { WireframePage } from "../wireframes/component-specs";
import { assembleWireframes, findPageWireframe, findSiteWireframe, keepLinksTo, PAGE_KINDS, type AssembledSite, type PageKind, type SiteWireframe } from "../wireframes/wireframes";
import { isPlusFeature, SITE_FEATURES, SITE_PURPOSES, type SiteFeature } from "./site-features";
import { FEATURE_PAGES } from "./wizard-directions";
import { lockWizard, requireWizard } from "./site-wizards";
import { directionOf, storeWizardPhotos } from "./wizard-build";

/**
 * Redesign an existing Site with the New Site wizard (#301, grill Q8, Q15):
 * started from the Site's Look screen with the Artist and features filled in
 * from the Site. Building a direction puts its wireframes in the Site's
 * Drafts and its CSS in an unpublished Theme version: the Site's addresses,
 * Detail layout URL patterns, Redirects and Content stay as they are, and
 * nothing changes live until the Designer publishes. The old look stays in
 * the Theme's versions, to restore.
 */

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type DraftComponent = PageDraft["components"][number];

/**
 * Which kind of Page each Component makes a Page, most telling first: a
 * Page's kind is the first here it holds. The home Page and Page not found
 * go by address.
 */
const KIND_BY_COMPONENT: [string, PageKind][] = [
  ["site-search", "search"],
  ["fan-club", "fan-club"],
  ["booking-contact", "book-us"],
  ["enquiry-form", "enquiry"],
  ["press-photos", "epk"],
  ["tech-rider", "epk"],
  ["downloads", "epk"],
  ["song-list", "songs"],
  ["release-discography", "releases"],
  ["gig-archive", "gigs"],
  ["video-gallery-list", "videos"],
  ["photo-gallery-list", "photos"],
  ["news-list", "news"],
  ["artist-bio", "about"],
  ["lineup-grid", "lineup"],
  ["press-quotes", "press"],
  ["link-list", "links"],
  ["countdown", "countdown"],
  ["gig-upcoming", "gigs"],
  ["mailing-list", "mailing-list"],
];

/** Kinds that stand in for each other when a Site has one and the direction wants the other. */
const STAND_INS: Partial<Record<PageKind, PageKind>> = { enquiry: "book-us", "book-us": "enquiry", about: "lineup", lineup: "about" };

/** The feature that adds each kind of Page: the wizard's FEATURE_PAGES the other way round, for any purpose. */
const FEATURE_OF: Partial<Record<PageKind, SiteFeature>> = Object.fromEntries(
  (Object.entries(FEATURE_PAGES) as [SiteFeature, (purpose: string | null) => PageKind[]][]).flatMap(([feature, kinds]) =>
    [...new Set([...kinds(null), ...SITE_PURPOSES.flatMap((p) => kinds(p.id))])].map((kind) => [kind, feature] as const),
  ),
);

type SitePage = Pick<SiteDraft, "pageId" | "path" | "title" | "draft"> & { wireframe: string | null; isFrame: boolean; detailOf: string | null };

/** The kind of Page this is: the Page wireframe it records, its address, else the Components it holds. Null for any other Page. */
export function pageKindOf(page: Pick<SitePage, "path" | "wireframe" | "isFrame" | "detailOf"> & { draft: Pick<PageDraft, "components"> }): PageKind | null {
  if (page.isFrame || page.detailOf) return null;
  const recorded = wireframeOf(page);
  if (recorded) return recorded.kind;
  if (page.path === "/") return "home";
  if (page.path === NOT_FOUND_PATH) return "not-found";
  const types = new Set(page.draft.components.map((c) => c.type));
  return KIND_BY_COMPONENT.find(([type]) => types.has(type))?.[1] ?? null;
}

/** Links in a header's navigation setting ("Label | /path" lines). */
const navigationPaths = (navigation: unknown) =>
  new Set(
    String(typeof navigation === "string" ? navigation : "")
      .split("\n")
      .map((line) => line.split("|")[1]?.trim())
      .filter(Boolean),
  );

/**
 * The Site's Page for each kind it has. Where several Pages are of one kind,
 * the one that records it as its wireframe wins, then the one at the kind's
 * usual address, then one in the menu, then the shortest address.
 */
export function sitePagesByKind(sitePages: SitePage[]): Map<PageKind, SitePage> {
  const header = sitePages.find((p) => p.isFrame)?.draft.components.find((c) => c.type === "header");
  const inMenu = navigationPaths(header?.props.navigation);
  const rank = (page: SitePage, kind: PageKind) => [wireframeOf(page) ? 0 : 1, page.path === PAGE_KINDS[kind].path ? 0 : 1, inMenu.has(page.path) ? 0 : 1, page.path.length];
  const better = (a: SitePage, b: SitePage, kind: PageKind) => {
    const [ra, rb] = [rank(a, kind), rank(b, kind)];
    const i = ra.findIndex((v, n) => v !== rb[n]);
    return i === -1 ? a.path < b.path : ra[i] < rb[i];
  };
  const byKind = new Map<PageKind, SitePage>();
  for (const page of sitePages) {
    const kind = pageKindOf(page);
    if (!kind) continue;
    const held = byKind.get(kind);
    if (!held || better(page, held, kind)) byKind.set(kind, page);
  }
  return byKind;
}

/** The features a Site's Pages show, to tick in its redesign. Plus features are left for the Designer, as in any wizard. */
export function featuresOfSite(byKind: ReadonlyMap<PageKind, unknown>): SiteFeature[] {
  const found = new Set([...byKind.keys()].flatMap((kind) => FEATURE_OF[kind] ?? []));
  return SITE_FEATURES.filter((f) => found.has(f.id) && !isPlusFeature(f.id)).map((f) => f.id);
}

async function sitePagesOf(db: Db | Tx, siteId: string): Promise<SitePage[]> {
  const rows = await db.select({ id: pages.id, wireframe: pages.wireframe, isFrame: pages.isFrame, detailOf: pages.detailOf, detailTag: pages.detailTag }).from(pages).where(eq(pages.siteId, siteId));
  const drafts = new Map((await siteDrafts(db, siteId)).map((d) => [d.pageId, d]));
  return rows.flatMap((row) => {
    const d = drafts.get(row.id);
    return d ? [{ pageId: row.id, path: d.path, title: d.title, draft: d.draft, wireframe: row.wireframe, isFrame: row.isFrame, detailOf: row.detailOf }] : [];
  });
}

/**
 * Start (or carry on) redesigning a Site: a wizard for its Artist with the
 * features its Pages show ticked. One redesign per Site at a time: an open
 * one is carried on by whoever may work on it.
 */
export async function startRedesign(db: Db, actor: Actor, siteId: string) {
  const site = await siteForDesign(db, actor, siteId);
  const [open] = await db.select({ id: siteWizards.id }).from(siteWizards).where(eq(siteWizards.siteId, site.id));
  if (open) {
    await requireWizard(db, actor, open.id).catch((error: unknown) => {
      // Someone else's, which this Staff member may not carry on.
      throw error instanceof WorkspaceError && error.code === "wizard-not-found" ? new WorkspaceError("redesign-open-elsewhere") : error;
    });
    return open.id;
  }
  const features = featuresOfSite(sitePagesByKind(await sitePagesOf(db, site.id)));
  const [row] = await db
    .insert(siteWizards)
    .values({ workspaceId: actor.workspaceId, createdBy: actor.id, artistId: site.artistId, siteId: site.id, features: features.length ? features : null })
    .onConflictDoNothing()
    .returning({ id: siteWizards.id });
  // Two presses at once: the other made it.
  if (!row) return startRedesign(db, actor, siteId);
  log.info("wizard.redesign_started", { wizardId: row.id, siteId: site.id, features: features.length });
  return row.id;
}

/** A Site as a redesign finds it: its Pages as their editors see them, and whether an address already answers otherwise (a Redirect, or a Legal page). */
type SiteAsItIs = { pages: SitePage[]; answersAt: (path: string) => boolean };

async function siteAsItIs(db: Db | Tx, siteId: string): Promise<SiteAsItIs> {
  const [site] = await db.select({ redirects: sites.redirects }).from(sites).where(eq(sites.id, siteId));
  const parsed = parseRedirects(site?.redirects ?? "");
  const rules = parsed.ok ? parsed.rules : [];
  const legal = new Set(Object.values(LEGAL_PATHS));
  // A Redirect to a Content item (such as "/{slug} | song") answers only for items that exist, so a new Page there takes nothing away.
  return { pages: await sitePagesOf(db, siteId), answersAt: (path) => legal.has(path) || matchRedirects(rules, path).some((match) => !("item" in match)) };
}

/** One kind of Page in a redesign: the wireframe's Page, and the address and title it gets on the Site. */
type RedesignedPage = { kind: PageKind; page: AssembledSite["pages"][number]; path: string; title: string; isNew: boolean };

/**
 * The Pages a direction gives an existing Site: each kind at the Site's own
 * address for it, else at its usual one, if nothing answers there yet (a Page,
 * a Redirect or a Legal page), else left out. Its Detail layouts, and the Site
 * frame.
 */
function redesignedPages(direction: typeof siteWizardDirections.$inferSelect, site: SiteAsItIs, registry: ComponentRegistry): WantedPage[] {
  const assembled = assembleWireframes({ site: direction.siteWireframe, pages: direction.pages.map((p) => ({ kind: p.kind as PageKind, wireframe: p.wireframe })) });
  const byKind = sitePagesByKind(site.pages);
  const chosenKinds = new Set(assembled.pages.map((p) => findPageWireframe(p.wireframe)?.kind));
  const targetOf = (kind: PageKind) => byKind.get(kind) ?? (STAND_INS[kind] && !chosenKinds.has(STAND_INS[kind]) ? byKind.get(STAND_INS[kind]) : undefined);
  const sitePaths = new Set(site.pages.filter((p) => !p.isFrame && !p.detailOf).map((p) => p.path));

  const pageList = assembled.pages.flatMap((page): RedesignedPage[] => {
    const kind = findPageWireframe(page.wireframe)!.kind;
    const target = targetOf(kind);
    if (target) return [{ kind, page, path: target.path, title: target.title, isNew: false }];
    return sitePaths.has(page.path) || site.answersAt(page.path) ? [] : [{ kind, page, path: page.path, title: page.title, isNew: true }];
  });
  // Links the wireframes make to a kind's usual address go to the Site's own Page for it.
  const moved = new Map(pageList.map((p) => [p.page.path, p.path]));
  const keepLinks = keepLinksTo(new Set([...sitePaths, ...pageList.map((p) => p.path)]), moved);

  const wanted: WantedPage[] = pageList.map(({ kind, page, path, title }) => ({
    kind: "page",
    path,
    title,
    components: componentsOf(keepLinks(withPageTitle(page.components, kind, title)), registry),
    wireframe: page.wireframe,
  }));
  for (const [contentType, layout] of Object.entries(assembled.detailLayouts) as [ContentType, WireframePage][]) {
    const list = pageList.find((p) => layout.path.startsWith(`${p.page.path}/`));
    if (!list) continue;
    // A Detail layout the Site has keeps its URL pattern (draftPagesOnSite keeps the Page's own address); a new one goes under its list Page, unless a Redirect answers there.
    const has = site.pages.some((p) => p.detailOf === contentType);
    const path = `${list.path}${layout.path.slice(list.page.path.length)}`;
    if (!has && site.answersAt(path.replace(/\{[^}]+\}/g, "x"))) continue;
    wanted.push({ kind: "detail", detailOf: contentType, path, title: layout.title, components: componentsOf(keepLinks(layout.components), registry) });
  }
  wanted.push({ kind: "frame", path: FRAME_PATH, title: "Site frame", components: redesignedFrame(findSiteWireframe(direction.siteWireframe)!, site.pages, pageList, registry) });
  return wanted;
}

/**
 * The Site frame in the direction's Site wireframe: the header's links,
 * logo and other settings, the footer and anything else in the frame (such
 * as an announcement bar) stay; the header takes the wireframe's arrangement,
 * and Pages new to the Site join its menu.
 */
function redesignedFrame(wireframe: SiteWireframe, sitePages: SitePage[], pageList: RedesignedPage[], registry: ComponentRegistry): DraftComponent[] {
  const frame = sitePages.find((p) => p.isFrame)?.draft.components ?? [];
  const header = frame.find((c) => c.type === "header");
  const menuLines = (list: RedesignedPage[]) => list.flatMap((p) => (PAGE_KINDS[p.kind].nav ? [`${PAGE_KINDS[p.kind].nav} | ${p.path}`] : []));
  if (!header) {
    const navigation = menuLines(pageList).join("\n");
    return componentsOf([{ type: "header", props: { ...wireframe.header, navigation } }, ...(frame.length ? [] : [{ type: "page-content" }, { type: "footer" }])], registry).concat(frame);
  }
  const navigation = [String(header.props.navigation ?? "").trim(), ...menuLines(pageList.filter((p) => p.isNew))].filter(Boolean).join("\n");
  return frame.map((c) => (c.id === header.id ? { ...c, props: { ...c.props, ...wireframe.header, navigation } } : c));
}

/** A redesign's wizard and direction, if the actor may build it on the wizard's Site. */
async function redesignToBuild(db: Db, actor: Actor, wizardId: string, directionId: string) {
  const row = await requireWizard(db, actor, wizardId);
  if (!row.siteId || !row.artistId) throw new WorkspaceError("wizard-not-found");
  const site = await siteForDesign(db, actor, row.siteId);
  const direction = await directionOf(db, wizardId, directionId);
  return { row: { ...row, artistId: row.artistId }, site, direction };
}

/** Titles of the Site's Pages whose unpublished changes building this direction would replace, to ask first. */
export async function redesignDraftsInTheWay(db: Db, actor: Actor, wizardId: string, directionId: string, registry: ComponentRegistry = componentRegistry) {
  const { site, direction } = await redesignToBuild(db, actor, wizardId, directionId);
  return pagesWithDraftsReplacedBy(db, actor, site.id, redesignedPages(direction, await siteAsItIs(db, site.id), registry));
}

type RedesignOptions = {
  /** The titles of the Pages whose unpublished changes the Designer agreed to replace (redesignDraftsInTheWay), or null. */
  replacing: string[] | null;
  storage?: MediaStorage;
  /** Checks the Site for accessibility after (src/ai/design-checks.ts); left out, no check runs. */
  check?: DesignCheckRun;
  registry?: ComponentRegistry;
};

/**
 * Build a direction on the Site the wizard redesigns: the direction's Page
 * wireframes go into the Drafts of the Site's Pages of each kind (new kinds
 * as unpublished Pages), its Site wireframe into the Site frame's Draft and
 * its CSS into a new unpublished Theme version on the plain wireframe tokens.
 * Pages it has no kind for, Redirects and Content are untouched. Unpublished
 * changes already on a Page are replaced only when `replacing` names exactly
 * those Pages; otherwise nothing is built and they are named. The wizard's photos join the
 * media library; the Artist's profile is left as it is (it is live).
 */
export async function buildRedesign(db: Db, actor: Actor, wizardId: string, directionId: string, options: RedesignOptions) {
  const { row, site, direction } = await redesignToBuild(db, actor, wizardId, directionId);
  const storage = options.storage ?? mediaStorage();
  const registry = options.registry ?? componentRegistry;
  const artistId = row.artistId;

  const { stored, discardAll } = await storeWizardPhotos(db, storage, wizardId, artistId);
  let built: { draftsInTheWay: string[] } | { sessionId: string; changed: number; made: number; skipped: number; themeVersion: number };
  try {
    built = await db.transaction(async (tx) => {
      await lockWizard(tx, wizardId);
      const [latest] = await tx.select().from(siteWizards).where(eq(siteWizards.id, wizardId));
      if (!latest) throw new WorkspaceError("wizard-not-found");
      const inTx = tx as unknown as Db;
      const wanted = redesignedPages(direction, await siteAsItIs(tx, site.id), registry);
      // Replaced only when they are the ones the Designer agreed to: changes made since are named again.
      const inTheWay = await pagesWithDraftsReplacedBy(inTx, actor, site.id, wanted);
      const agreed = options.replacing ? [...options.replacing].sort().join("\n") === [...inTheWay].sort().join("\n") : false;
      if (inTheWay.length > 0 && !agreed) return { draftsInTheWay: inTheWay };
      const drafts = await draftPagesOnSite(inTx, actor, site.id, wanted, { replaceDrafts: true });
      if ("draftsInTheWay" in drafts) return drafts;
      const themeVersion = await addLook(tx, site.id, direction.css, actor.id);
      if (stored.length) await tx.insert(media).values(stored.map((s) => newMediaRow(artistId, s.files, s.filename, { altText: null, uploadedBy: actor.id })));
      const [session] = await tx
        .insert(designSessions)
        .values({ siteId: site.id, createdBy: actor.id, brief: latest.brief || `Direction ${direction.number}: ${direction.name}`, builtAt: new Date(), refinesSite: true })
        .returning({ id: designSessions.id });
      await tx.delete(siteWizards).where(eq(siteWizards.id, wizardId));
      return { ...drafts, themeVersion, sessionId: session.id };
    });
  } catch (error) {
    await discardAll();
    throw error;
  }
  if ("draftsInTheWay" in built) {
    await discardAll();
    return built;
  }

  log.info("wizard.redesign_built", { wizardId, siteId: site.id, directionId, photos: stored.length, siteWireframe: direction.siteWireframe, changed: built.changed, made: built.made, skipped: built.skipped });
  await storage.deleteFolder(wizardId).catch((error: unknown) => log.error("wizard.files_not_deleted", error, { wizardId }));
  if (options.check) await checkDesign(db, site.id, built.sessionId, options.check);
  return { siteId: site.id, sessionId: built.sessionId, themeVersion: built.themeVersion };
}

/**
 * The direction's look as the Site's newest, unpublished Theme version, on
 * the plain wireframe tokens (ADR 0014: the look is all CSS). The Site needs
 * its Design check before it publishes again.
 */
async function addLook(tx: Tx, siteId: string, css: string, createdBy: string) {
  await tx.select({ id: sites.id }).from(sites).where(eq(sites.id, siteId)).for("update");
  const [{ newest }] = await tx.select({ newest: max(themeVersions.number) }).from(themeVersions).where(eq(themeVersions.siteId, siteId));
  const number = (newest ?? 0) + 1;
  await tx.insert(themeVersions).values({ siteId, number, tokens: WIREFRAME_TOKENS, customCss: css, createdBy });
  const unchecked: DesignCheck = { state: "unchecked", checkedAt: new Date().toISOString(), failures: [] };
  await tx.update(sites).set({ designCheck: unchecked }).where(eq(sites.id, siteId));
  return number;
}
