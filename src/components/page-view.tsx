import { log } from "../observability/log";
import type { PublishedPage } from "../sites/load-page";
import { noMedia, type MediaLookup } from "./media";
import { componentRegistry, type ComponentRegistry } from "./registry";

/**
 * Renders a Page's ordered stack of Components. A Component whose type is
 * unknown, or whose stored settings no longer pass its schema, is skipped so
 * the rest of the Page still shows, and logged as `component.render_skipped`.
 */
export function PageView({
  page,
  registry = componentRegistry,
  media = noMedia,
}: {
  page: PublishedPage;
  registry?: ComponentRegistry;
  media?: MediaLookup;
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
        const Component = definition.render;
        return <Component key={i} {...parsed.data} media={media} />;
      })}
    </main>
  );
}

/** The media ids a Page's Components refer to through their media settings, to load before rendering. */
export function mediaIdsOf(page: PublishedPage, registry: ComponentRegistry = componentRegistry): string[] {
  return page.components.flatMap((placed) => {
    const definition = registry.get(placed.type);
    const props = (placed.props ?? {}) as Record<string, unknown>;
    return (definition?.fields ?? [])
      .filter((field) => field.kind === "media")
      .map((field) => props[field.name])
      .filter((value): value is string => typeof value === "string" && value !== "");
  });
}
