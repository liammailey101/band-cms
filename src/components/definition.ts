import type { ComponentType } from "react";
import type { z } from "zod";

/** How one setting is edited in the Page builder. Each kind maps a form value to a prop and back. */
export type SettingsField = {
  /** The prop this field sets. */
  name: string;
  label: string;
  hint?: string;
} & (
  | { kind: "text" | "textarea" | "url" | "number" | "checkbox" | "rich-text" }
  | { kind: "select"; options: { value: string; label: string }[] }
);

/**
 * Everything the platform needs to know about one Component type. Adding a
 * Component to the library means writing one of these and registering it:
 * the Page builder, validation and rendering all work from it.
 */
export type ComponentDefinition<Props extends Record<string, unknown> = Record<string, unknown>> = {
  /** Stored name, e.g. "rich-text". Never change it once Pages use it. */
  type: string;
  /** What Designers see, e.g. "Rich text". */
  name: string;
  description: string;
  /** The settings schema: every save is validated against it. */
  schema: z.ZodType<Props>;
  /** Settings for a newly added Component; must pass the schema. */
  defaults: Props;
  /** One form field per setting, in order. */
  fields: SettingsField[];
  /**
   * Base CSS, emitted in the `components` cascade layer. Use only the
   * Component's own `c-<type>` class names (a public contract customer CSS
   * targets) and Theme tokens (`var(--bc-*)`), never fixed colours or fonts.
   */
  css?: string;
  /**
   * The class names customer CSS may target, with what each styles. A public
   * contract: shown to Designers and listed in docs/site-css.md, so never
   * rename one once released.
   */
  classNames: { selector: string; description: string }[];
  render: ComponentType<Props>;
};

/** Declare a Component, keeping its props type checked across schema, defaults and renderer. */
export function defineComponent<Props extends Record<string, unknown>>(definition: ComponentDefinition<Props>) {
  return definition as unknown as ComponentDefinition;
}
