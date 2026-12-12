import { log } from "../observability/log";
import type { PublishedPage } from "../sites/load-page";
import type { ComponentContext } from "./definition";
import { componentRegistry, type ComponentRegistry } from "./registry";

/** Marks a Component whose data could not be loaded: it is left off the Page rather than shown half-filled. */
export const LOAD_FAILED = Symbol("component data failed to load");

/**
 * Each Component's data, in Page order, from its definition's `load`: fetched
 * together before the Page renders. Components without `load` get undefined.
 * One that fails is logged as `component.load_failed` and left off, so the
 * rest of the Page still shows.
 *
 * For the page cache (src/sites/page-cache.ts): `only` loads just those positions (the rest are
 * undefined), and `visitorSlots` collects the positions whose data depends on the visitor: marked
 * `perVisitor`, or reading the signed-in Fan.
 */
export async function loadPageData(
  page: Pick<PublishedPage, "components">,
  context: ComponentContext,
  registry: ComponentRegistry = componentRegistry,
  options: { only?: ReadonlySet<number>; visitorSlots?: Set<number> } = {},
): Promise<unknown[]> {
  const { only, visitorSlots } = options;
  return Promise.all(
    page.components.map(async (placed, position) => {
      if (only && !only.has(position)) return undefined;
      const definition = registry.get(placed.type);
      if (!definition?.load) return undefined;
      const parsed = definition.schema.safeParse(placed.props);
      if (!parsed.success) return undefined;
      if (definition.perVisitor) visitorSlots?.add(position);
      const own: ComponentContext = { ...context, componentId: placed.id ?? null, pageComponents: page.components };
      const watched = visitorSlots
        ? new Proxy(own, {
            get(target, key, receiver) {
              if (key === "fan") visitorSlots.add(position);
              return Reflect.get(target, key, receiver);
            },
          })
        : own;
      try {
        return await definition.load(parsed.data, watched);
      } catch (error) {
        log.error("component.load_failed", error, { type: placed.type, position });
        return LOAD_FAILED;
      }
    }),
  );
}
