import { cloneElement, Fragment, isValidElement, type ReactElement, type ReactNode } from "react";
import { log } from "../observability/log";
import type { PublishedPage } from "../sites/load-page";
import { pageHookAttributes, type PageHooks } from "../sites/page-hooks";
import { noMedia, type MediaLookup } from "./media";
import { LOAD_FAILED } from "./page-data";
import { contentsBySlot, PAGE_CONTENT_TYPE, pageTree } from "./page-tree";
import { componentRegistry, type ComponentRegistry } from "./registry";

/**
 * Renders a Page's Components, layout Components holding theirs. A Component
 * whose type is unknown, or whose stored settings no longer pass its schema,
 * is skipped (with anything inside it) so the rest of the Page still shows,
 * and logged as `component.render_skipped`. `data` holds each Component's
 * loaded data, in order (src/components/page-data.ts).
 *
 * A skip link to the main content comes first (WCAG 2.4.1). The Site frame's
 * page-content Component is the `<main>` landmark; a Page shown without one
 * is wrapped in `<main>` here.
 */
export function PageView({
  page,
  registry = componentRegistry,
  media = noMedia,
  data = [],
  banner = null,
  after = null,
  hooks = null,
  aim = false,
}: {
  page: PublishedPage;
  registry?: ComponentRegistry;
  media?: MediaLookup;
  data?: unknown[];
  /** Shown after the skip link, before the Page: the cookie banner until the visitor chooses. */
  banner?: ReactNode;
  /** Shown after the Page, outside its landmarks' content: the cookie settings link on live Sites. */
  after?: ReactNode;
  /** What customer CSS can tell this Page by: the whole Page, frame included, is wrapped in a `bc-page` element carrying them. */
  hooks?: PageHooks | null;
  /**
   * For the AI site creator's aiming preview (#212): each Component's own
   * outermost element carries `data-bc-aim` with its id, so a click can say
   * which it was. No wrapper is added, so the Page's CSS applies just as it
   * does for visitors; a Component whose outermost element is its own client
   * code or a fragment carries none and is aimed at from the list instead.
   */
  aim?: boolean;
}) {
  const tree = pageTree(page.components, registry);

  function render(i: number): ReactNode {
    const placed = page.components[i];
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
    const slots = definition.container
      ? contentsBySlot(tree, i, definition.container.slots(parsed.data)).map((items, slot) => (
          <Fragment key={slot}>{items.map(render)}</Fragment>
        ))
      : [];
    const Component = definition.render;
    if (aim) {
      // Called here rather than as an element, to reach the element it renders. Every render is a plain,
      // synchronous function using no hooks (its client parts are elements inside it): page-view.test.tsx checks.
      const rendered = (Component as (props: Record<string, unknown>) => ReactNode)({ ...parsed.data, media, data: data[i], slots });
      return isValidElement(rendered) && typeof rendered.type === "string" ? (
        cloneElement(rendered as ReactElement<Record<string, unknown>>, { key: i, "data-bc-aim": placed.id })
      ) : (
        <Fragment key={i}>{rendered}</Fragment>
      );
    }
    return <Component key={i} {...parsed.data} media={media} data={data[i]} slots={slots} />;
  }

  const framed = tree.roots.some((i) => page.components[i].type === PAGE_CONTENT_TYPE);
  const whole = (
    <>
      <a className="bc-skip-link" href="#main">
        Skip to content
      </a>
      {banner}
      {framed ? tree.roots.map(render) : <main id="main">{tree.roots.map(render)}</main>}
      {after}
    </>
  );
  return hooks ? (
    <div className="bc-page" {...pageHookAttributes(hooks)}>
      {whole}
    </div>
  ) : (
    whole
  );
}
