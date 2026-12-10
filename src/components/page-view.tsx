import { log } from "../observability/log";
import type { PublishedPage } from "../sites/load-page";
import { noMedia, type MediaLookup } from "./media";
import { LOAD_FAILED } from "./page-data";
import { componentRegistry, type ComponentRegistry } from "./registry";

/**
 * Renders a Page's ordered stack of Components. A Component whose type is
 * unknown, or whose stored settings no longer pass its schema, is skipped so
 * the rest of the Page still shows, and logged as `component.render_skipped`.
 * `data` holds each Component's loaded data, in order (src/components/page-data.ts).
 */
export function PageView({
  page,
  registry = componentRegistry,
  media = noMedia,
  data = [],
}: {
  page: PublishedPage;
  registry?: ComponentRegistry;
  media?: MediaLookup;
  data?: unknown[];
}) {
  return (
    <main>
      {page.components.map((placed, i) => {
        const definition = registry.get(placed.type);
        if (!definition) {
          log.warn("component.render_skipped", { type: placed.type, position: i, reason: "type-unknown" });
          return null;
        }
        const parsed = definition.schema.safeParse(placed.props);
        if (!parsed.success) {
          const issue = parsed.error.issues[0];
          log.warn("component.render_skipped", {
            type: placed.type,
            position: i,
            reason: "settings-invalid",
            setting: issue?.path.join(".") ?? "",
            problem: issue?.code ?? "",
          });
          return null;
        }
        if (data[i] === LOAD_FAILED) return null;
        const Component = definition.render;
        return <Component key={i} {...parsed.data} media={media} data={data[i]} />;
      })}
    </main>
  );
}
