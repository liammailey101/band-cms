import { eq } from "drizzle-orm";
import { componentRegistry, type ComponentRegistry } from "../components/registry";
import type { Db } from "../db/client";
import { componentInstances, pages, sites, themeVersions, type ContentType, type PageDraft } from "../db/schema";
import { FRAME_PATH, placedComponents } from "../page-builder/page-builder";
import { componentsOf, type BaseTemplate, type TemplatePage } from "./base-templates";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Give a new Site everything in a Base template, live: its Pages (the home
 * Page titled with the Site's name), Site frame, Detail layouts, and Theme as
 * published version 1. Every Component gets a new id, so nothing is shared
 * with the template or with other Sites made from it.
 */
export async function applyBaseTemplate(
  tx: Tx,
  site: { id: string; name: string },
  template: BaseTemplate,
  options: { createdBy?: string | null; registry?: ComponentRegistry } = {},
) {
  const registry = options.registry ?? componentRegistry;
  const now = new Date();
  const make = async (page: TemplatePage, extra: { detailOf?: ContentType; isFrame?: boolean } = {}) => {
    const title = page.path === "/" && !extra.detailOf && !extra.isFrame ? site.name : page.title;
    const draft: PageDraft = { path: page.path, title, seoTitle: null, seoDescription: null, components: componentsOf(page.components, registry) };
    const [created] = await tx
      .insert(pages)
      .values({ siteId: site.id, path: page.path, title, publishedAt: now, ...extra })
      .returning({ id: pages.id });
    if (draft.components.length > 0) {
      await tx.insert(componentInstances).values(
        placedComponents(draft).map((c, position) => ({
          id: draft.components[position].id,
          pageId: created.id,
          position,
          type: c.type,
          props: c.props,
          parentPosition: c.parent,
          slot: c.slot,
        })),
      );
    }
  };

  for (const page of template.pages) await make(page);
  await make({ path: FRAME_PATH, title: "Site frame", components: template.frame }, { isFrame: true });
  for (const [contentType, layout] of Object.entries(template.detailLayouts) as [ContentType, TemplatePage][]) {
    await make(layout, { detailOf: contentType });
  }
  await tx.insert(themeVersions).values({ siteId: site.id, number: 1, ...template.theme, createdBy: options.createdBy ?? null });
  await tx.update(sites).set({ publishedThemeVersion: 1 }).where(eq(sites.id, site.id));
}
