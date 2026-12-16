import { and, eq, isNotNull, isNull } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import { componentRegistry, type ComponentRegistry } from "../components/registry";
import type { Db } from "../db/client";
import { pages, sites, type DesignCheck, type PageDraft } from "../db/schema";
import { changeDraft, editablePage } from "../page-builder/page-builder";
import { componentsOf, type ComponentSpec } from "./component-specs";
import { findPageWireframe, keepLinksTo, PAGE_KINDS, pageWireframesFor, type PageKind, type PageWireframe } from "./wireframes";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
type PageRow = typeof pages.$inferSelect;

/**
 * Try another layout (#299, ADR 0014): a Page built from a Page wireframe can
 * switch to another Page wireframe of its kind. It is free and keeps the
 * Page's address, title and Content (Components only show Content, they never
 * hold it); the Site's CSS styles it as it is. Undo puts back the layout the
 * Page had before. "Match the look" (src/ai/match-look.ts) is one AI step.
 */

/** What Try another layout offers a Page: its kind, the wireframe it is from (if known), the others of its kind, and the layout Undo would put back. */
export type PageLayouts = {
  kind: PageKind;
  current: PageWireframe | null;
  others: PageWireframe[];
  undo: { name: string | null } | null;
};

/** The Page wireframe a Page records, if it is one still in the library. */
export const wireframeOf = (row: Pick<PageRow, "wireframe">): PageWireframe | null => (row.wireframe ? findPageWireframe(row.wireframe) : null);

/**
 * The kind of Page this is: from the wireframe it was built from, else from
 * its address, so Pages built before wireframes were recorded can try one too.
 * Null for the Site frame, a Detail layout, or a Page at no kind's address.
 */
function kindOf(row: Pick<PageRow, "wireframe" | "path" | "isFrame" | "detailOf">): PageKind | null {
  if (row.isFrame || row.detailOf) return null;
  const recorded = wireframeOf(row);
  if (recorded) return recorded.kind;
  const byPath = (Object.keys(PAGE_KINDS) as PageKind[]).find((kind) => PAGE_KINDS[kind].path === row.path);
  return byPath ?? null;
}

/** Try another layout's choices for a Page, or null when the Page has no kind to choose from. */
export async function pageLayouts(db: Db, actor: Actor, pageId: string): Promise<PageLayouts | null> {
  await editablePage(db, actor, pageId);
  const [row] = await db.select().from(pages).where(eq(pages.id, pageId));
  const kind = kindOf(row);
  if (!kind) return null;
  const current = wireframeOf(row);
  const others = pageWireframesFor(kind).filter((w) => w.id !== current?.id);
  if (others.length === 0) return null;
  const undo = row.layoutBefore ? { name: row.layoutBefore.wireframe ? (findPageWireframe(row.layoutBefore.wireframe)?.name ?? null) : null } : null;
  return { kind, current, others, undo };
}

/** A Site's Page addresses (not its frame or Detail layouts), to keep a wireframe's links to Pages it has. */
async function sitePaths(tx: Tx, siteId: string) {
  const rows = await tx.select({ path: pages.path }).from(pages).where(and(eq(pages.siteId, siteId), eq(pages.isFrame, false), isNull(pages.detailOf)));
  return new Set(rows.map((r) => r.path));
}

/** The wireframe's own heading for its kind, such as "News", becomes the Page's title, which the Designer may have changed. */
export function withPageTitle(specs: ComponentSpec[], kind: PageKind, title: string): ComponentSpec[] {
  const own = PAGE_KINDS[kind].title;
  return specs.map((spec) => (spec.props?.heading === own ? { ...spec, props: { ...spec.props, heading: title } } : spec));
}

/**
 * A Site designed with AI needs its Design check again after a layout change
 * (the wireframe passed it in greyscale, not in the Site's CSS), so its Pages
 * can't be published until the check runs. A Site never checked needs none.
 */
async function needCheckAgain(tx: Tx, siteId: string) {
  const unchecked: DesignCheck = { state: "unchecked", checkedAt: new Date().toISOString(), failures: [] };
  await tx.update(sites).set({ designCheck: unchecked }).where(and(eq(sites.id, siteId), isNotNull(sites.designCheck)));
}

/**
 * Switch the Page's Draft to another Page wireframe of its kind: its
 * Components are replaced by the wireframe's (new ids, links to Pages the Site
 * hasn't got left empty); its address, title and search settings stay. The
 * layout it had is kept for Undo.
 */
export async function tryAnotherLayout(db: Db, actor: Actor, pageId: string, wireframeId: string, options: { registry?: ComponentRegistry } = {}) {
  const registry = options.registry ?? componentRegistry;
  await changeDraft(
    db,
    actor,
    pageId,
    "layout_changed",
    async (draft, { row, tx, logFields }) => {
      const kind = kindOf(row);
      if (!wireframeId) throw new WorkspaceError("wireframe-missing", "wireframe");
      const wireframe = findPageWireframe(wireframeId);
      if (!kind || !wireframe || wireframe.kind !== kind) throw new WorkspaceError("wireframe-unknown", "wireframe");
      if (wireframe.id === row.wireframe) throw new WorkspaceError("wireframe-same", "wireframe");
      const keepLinks = keepLinksTo(await sitePaths(tx, row.siteId));
      const components = componentsOf(keepLinks(withPageTitle(wireframe.components, kind, draft.title)), registry);
      await tx.update(pages).set({ wireframe: wireframe.id, layoutBefore: { wireframe: row.wireframe, components: draft.components } }).where(eq(pages.id, row.id));
      await needCheckAgain(tx, row.siteId);
      logFields.wireframe = wireframe.id;
      return { ...draft, components } satisfies PageDraft;
    },
  );
}

/**
 * Put back the Components the Page had before its last Try another layout,
 * into its Draft: changes made to the Page since go too. One swap back only.
 * A Match the look step stays until undone on the Refine with AI screen.
 */
export async function undoLayout(db: Db, actor: Actor, pageId: string) {
  await changeDraft(db, actor, pageId, "layout_changed", async (draft, { row, tx, logFields }) => {
    const before = row.layoutBefore;
    if (!before) throw new WorkspaceError("wireframe-nothing-to-undo");
    await tx.update(pages).set({ wireframe: before.wireframe, layoutBefore: null }).where(eq(pages.id, row.id));
    await needCheckAgain(tx, row.siteId);
    logFields.undone = "true";
    return { ...draft, components: before.components };
  });
}
