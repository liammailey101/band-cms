import { componentRegistry, type ComponentRegistry } from "../components/registry";
import type { PageDraft } from "../db/schema";

/**
 * Placing brief images ticked "use on the Site" (#208) in a design: each goes
 * into the next picture setting on the Page (a Hero banner's or an Image's).
 */

/** The picture setting a Component has (such as a Hero banner's or an Image's), if any. */
export function pictureFieldOf(type: string, registry: ComponentRegistry = componentRegistry) {
  return registry.get(type)?.fields.find((field) => field.kind === "media" && field.accept === "image")?.name ?? null;
}

/** A Page's Components with these media placed, in order, in its picture settings (first Hero banner or Image first). */
export function withPlacedImages(components: PageDraft["components"], mediaIds: string[], registry: ComponentRegistry = componentRegistry): PageDraft["components"] {
  const waiting = [...mediaIds];
  return components.map((component) => {
    const field = waiting.length > 0 ? pictureFieldOf(component.type, registry) : null;
    return field ? { ...component, props: { ...component.props, [field]: waiting.shift() } } : component;
  });
}
