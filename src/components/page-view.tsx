import type { PublishedPage } from "../sites/load-page";
import { componentRegistry, type ComponentRegistry } from "./registry";

/**
 * Renders a Page's ordered stack of Components. A Component whose type is
 * unknown, or whose stored settings no longer pass its schema, is skipped so
 * the rest of the Page still shows.
 */
export function PageView({ page, registry = componentRegistry }: { page: PublishedPage; registry?: ComponentRegistry }) {
  return (
    <main>
      {page.components.map((placed, i) => {
        const definition = registry.get(placed.type);
        if (!definition) return null;
        const parsed = definition.schema.safeParse(placed.props);
        if (!parsed.success) return null;
        const Component = definition.render;
        return <Component key={i} {...parsed.data} />;
      })}
    </main>
  );
}
