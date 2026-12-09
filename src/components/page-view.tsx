import type { ComponentType } from "react";
import type { PublishedPage } from "../sites/load-page";
import { RichText } from "./rich-text";

/** Every Component a Page can hold, by its stored type name. */
const components: Record<string, ComponentType<any>> = {
  "rich-text": RichText,
};

/** Renders a Page's ordered stack of Components. */
export function PageView({ page }: { page: PublishedPage }) {
  return (
    <main>
      {page.components.map((placed, i) => {
        const Component = components[placed.type];
        if (!Component) return null;
        return <Component key={i} {...(placed.props as object)} />;
      })}
    </main>
  );
}
