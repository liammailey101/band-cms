import { randomUUID } from "node:crypto";
import { componentRegistry, type ComponentRegistry } from "../components/registry";
import type { PageDraft } from "../db/schema";

/** One Component in a wireframe: its type, the settings that differ from its defaults, and what each slot holds (layout Components only). */
export type ComponentSpec = { type: string; props?: Record<string, unknown>; slots?: ComponentSpec[][] };

/** A Page as a wireframe describes it: its address, title and Components. */
export type WireframePage = { path: string; title: string; components: ComponentSpec[] };

type DraftComponent = PageDraft["components"][number];

/**
 * A wireframe's Components as a Page's Draft holds them: in order, each with
 * a new id, its defaults overlaid with the wireframe's settings, and those in
 * a layout Component naming it as parent.
 */
export function componentsOf(specs: ComponentSpec[], registry: ComponentRegistry = componentRegistry, newId: () => string = randomUUID): DraftComponent[] {
  const placed: DraftComponent[] = [];
  const add = (spec: ComponentSpec, inside?: { parent: string; slot: number }) => {
    const definition = registry.get(spec.type);
    if (!definition) throw new Error(`Wireframe Component "${spec.type}" is not in the library`);
    const id = newId();
    placed.push({ id, type: spec.type, props: { ...structuredClone(definition.defaults), ...spec.props }, ...(inside ?? {}) });
    spec.slots?.forEach((slot, index) => slot.forEach((child) => add(child, { parent: id, slot: index })));
  };
  specs.forEach((spec) => add(spec));
  return placed;
}
