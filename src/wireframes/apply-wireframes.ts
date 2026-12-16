import { componentRegistry, type ComponentRegistry } from "../components/registry";
import type { Db } from "../db/client";
import { pages, themeVersions, type ContentType, type PageDraft } from "../db/schema";
import { FRAME_PATH, insertLiveComponents } from "../page-builder/page-builder";
import { startSiteTheme } from "../themes/themes";
import { WIREFRAME_TOKENS } from "../themes/tokens";
import { componentsOf, type WireframePage } from "./component-specs";
import { assembleWireframes, type WireframeChoice } from "./wireframes";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Build a new Site, which has no Pages yet, from a choice of wireframes
 * (ADR 0014): its Pages (the home Page titled with the Site's name), Site
 * frame and Detail layouts, and its Theme, the greyscale wireframe tokens with
 * the given custom CSS as version 1. Every Component gets a new id.
 *
 * Published at once by default. With `publish: false` (the New Site wizard
 * building a Design direction) every Page is a Draft and the Theme an
 * unpublished version, so nothing is live until the Designer publishes.
 */
export async function applyWireframes(
  tx: Tx,
  site: { id: string; name: string },
  choice: WireframeChoice,
  options: { createdBy?: string | null; customCss?: string; publish?: boolean; registry?: ComponentRegistry } = {},
) {
  const { frame, pages: sitePages, detailLayouts } = assembleWireframes(choice);
  const registry = options.registry ?? componentRegistry;
  const publish = options.publish ?? true;
  const now = new Date();
  const make = async (page: WireframePage, extra: { detailOf?: ContentType; isFrame?: boolean; wireframe?: string } = {}) => {
    const title = page.path === "/" ? site.name : page.title;
    const draft: PageDraft = { path: page.path, title, seoTitle: null, seoDescription: null, components: componentsOf(page.components, registry) };
    const [created] = await tx
      .insert(pages)
      .values({ siteId: site.id, path: page.path, title, ...extra, ...(publish ? { publishedAt: now } : { draft }) })
      .returning({ id: pages.id });
    if (publish) await insertLiveComponents(tx, created.id, draft);
  };

  for (const { wireframe, ...page } of sitePages) await make(page, { wireframe });
  await make({ path: FRAME_PATH, title: "Site frame", components: frame }, { isFrame: true });
  for (const [contentType, layout] of Object.entries(detailLayouts) as [ContentType, WireframePage][]) await make(layout, { detailOf: contentType });

  const theme = { tokens: WIREFRAME_TOKENS, customCss: options.customCss ?? "" };
  if (publish) await startSiteTheme(tx, site.id, theme, options.createdBy ?? null);
  else await tx.insert(themeVersions).values({ siteId: site.id, number: 1, ...theme, createdBy: options.createdBy ?? null });
}
