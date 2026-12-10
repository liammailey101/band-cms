import type { ComponentRegistry } from "./registry";

/** The Component that marks where each Page's own Components go in the Site frame; it renders the `<main>` landmark. */
export const PAGE_CONTENT_TYPE = "page-content";

type Placed = { type: string; parent?: number | null; slot?: number };

/** Where each Component of a Page sits: on the Page itself, or in a slot of a layout Component. */
export type PageTree = {
  /** Components on the Page itself, in order. */
  roots: number[];
  /** Each layout Component's contents: slot number to Components, in order. */
  children: Map<number, Map<number, number[]>>;
};

/**
 * Arrange a Page's flat list of Components (each naming its parent's place
 * in the list) as a tree. Only layout Components can hold others: one whose
 * named parent is missing, not a layout Component, or itself, or that would
 * loop, is put on the Page itself, so nothing saved is lost from view.
 */
export function pageTree(components: Placed[], registry: ComponentRegistry): PageTree {
  const parentOf = (i: number): number | null => {
    const parent = components[i]?.parent;
    if (parent === null || parent === undefined || !Number.isInteger(parent) || parent === i) return null;
    const holder = components[parent];
    return holder && registry.get(holder.type)?.container ? parent : null;
  };
  const loops = (i: number) => {
    let at = parentOf(i);
    for (let steps = 0; at !== null && steps <= components.length; steps++) {
      if (at === i) return true;
      at = parentOf(at);
    }
    return at !== null;
  };
  const tree: PageTree = { roots: [], children: new Map() };
  components.forEach((placed, i) => {
    const parent = parentOf(i);
    if (parent === null || loops(i)) {
      tree.roots.push(i);
      return;
    }
    const slot = Number.isInteger(placed.slot) && placed.slot! >= 0 ? placed.slot! : 0;
    const slots = tree.children.get(parent) ?? new Map<number, number[]>();
    slots.set(slot, [...(slots.get(slot) ?? []), i]);
    tree.children.set(parent, slots);
  });
  return tree;
}

/**
 * A layout Component's contents in each of its `count` slots; any saved in
 * a slot past the last (after its columns were cut down) go in the last.
 */
export function contentsBySlot(tree: PageTree, index: number, count: number): number[][] {
  const slots = Array.from({ length: Math.max(1, count) }, () => [] as number[]);
  const saved = [...(tree.children.get(index) ?? new Map<number, number[]>()).entries()].sort(([a], [b]) => a - b);
  for (const [slot, items] of saved) slots[Math.min(slot, slots.length - 1)].push(...items);
  return slots;
}

/**
 * Where a Component shows, as the Page renders it: the Components beside it
 * in order (itself included), and the layout Component and slot holding them
 * (null on the Page itself). A slot past a layout Component's last counts as
 * its last, as when shown.
 */
export function placeOf(
  components: (Placed & { props: unknown })[],
  registry: ComponentRegistry,
  index: number,
): { siblings: number[]; parent: number | null; slot: number } {
  const tree = pageTree(components, registry);
  if (tree.roots.includes(index)) return { siblings: tree.roots, parent: null, slot: 0 };
  for (const parent of tree.children.keys()) {
    const definition = registry.get(components[parent].type)!;
    const parsed = definition.schema.safeParse(components[parent].props);
    const count = parsed.success ? definition.container!.slots(parsed.data) : 1;
    const slots = contentsBySlot(tree, parent, count);
    const slot = slots.findIndex((items) => items.includes(index));
    if (slot >= 0) return { siblings: slots[slot], parent, slot };
  }
  return { siblings: [index], parent: null, slot: 0 };
}
