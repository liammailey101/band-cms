import { PAGE_CONTENT_TYPE } from "../components/page-tree";
import type { PublishedPage } from "./load-page";

/**
 * A Page shown inside its Site frame (CONTEXT.md: Site frame): the frame's
 * Components (header, announcement bar, footer...) around it, with the Page's
 * own top-level Components placed in the frame's page-content Component. A
 * Site with no live frame, or a Page set to show without it, shows the Page in a
 * bare page-content. The Page keeps its own title and search settings.
 */
export function withSiteFrame(frame: PublishedPage | null, page: PublishedPage): PublishedPage {
  // A Page set to show without the frame (such as a Link-in-bio page) gets only the bare page-content.
  const frameComponents = page.hideFrame ? [] : [...(frame?.components ?? [])];
  let holder = frameComponents.findIndex((c) => c.type === PAGE_CONTENT_TYPE && (c.parent ?? null) === null);
  if (holder < 0) {
    frameComponents.push({ type: PAGE_CONTENT_TYPE, props: {}, parent: null, slot: 0 });
    holder = frameComponents.length - 1;
  }
  const offset = frameComponents.length;
  const own = page.components.map((c) => ({
    ...c,
    parent: c.parent === null || c.parent === undefined ? holder : c.parent + offset,
    slot: c.parent === null || c.parent === undefined ? 0 : (c.slot ?? 0),
  }));
  return { ...page, components: [...frameComponents, ...own] };
}
