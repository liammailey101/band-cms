import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineComponent } from "../components/definition";
import { ComponentRegistry, componentRegistry } from "../components/registry";
import { checkCustomCss } from "./custom-css";
import { CSS_LAYERS, siteStylesheet } from "./stylesheet";
import { DEFAULT_TOKENS } from "./tokens";

const banner = defineComponent<{ text: string }>({
  type: "banner",
  name: "Banner",
  description: "test",
  schema: z.object({ text: z.string() }),
  defaults: { text: "" },
  fields: [],
  css: ".c-banner { color: var(--bc-color-primary); }",
  classNames: [],
  render: () => null,
});

describe("a Site's stylesheet", () => {
  it("declares the four cascade layers first, in their fixed order", () => {
    const css = siteStylesheet({ tokens: DEFAULT_TOKENS });

    expect(CSS_LAYERS).toEqual(["reset", "components", "theme", "custom"]);
    expect(css.split("\n")[0]).toBe("@layer reset, components, theme, custom;");
  });

  it("puts each part in its own layer: reset, every Component's base CSS, Theme tokens, custom CSS", () => {
    const css = siteStylesheet({
      tokens: { ...DEFAULT_TOKENS, primary: "#222222" },
      registry: new ComponentRegistry([banner]),
      customCss: ".c-banner { font-weight: 700; }",
    });

    const at = (text: string) => css.indexOf(text);
    expect(at("@layer reset {")).toBeGreaterThan(0);
    expect(at("@layer components {")).toBeGreaterThan(at("@layer reset {"));
    expect(at(".c-banner { color: var(--bc-color-primary); }")).toBeGreaterThan(at("@layer components {"));
    expect(at("@layer theme {")).toBeGreaterThan(at(".c-banner { color"));
    expect(at("--bc-color-primary: #222222;")).toBeGreaterThan(at("@layer theme {"));
    expect(at("@layer custom {")).toBeGreaterThan(at("--bc-color-primary"));
    expect(at(".c-banner { font-weight: 700; }")).toBeGreaterThan(at("@layer custom {"));
  });

  it("serves the Site without custom CSS that fails its check, rather than letting it escape its layer", () => {
    const css = siteStylesheet({ tokens: DEFAULT_TOKENS, customCss: "} body { display: none }" });

    expect(css.slice(css.indexOf("@layer custom {"))).not.toContain("display: none");
    expect(css.trimEnd().endsWith("@layer custom {\n\n}")).toBe(true);
  });

  it("styles the library's Components from tokens only", () => {
    const css = siteStylesheet({ tokens: DEFAULT_TOKENS, registry: componentRegistry });
    const componentCss = css.slice(css.indexOf("@layer components {"), css.indexOf("@layer theme {"));

    expect(componentCss).toContain(".c-rich-text");
    expect(componentCss).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });

  // Wireframes are look-free (ADR 0014): every colour a Component shows comes from a Theme token (at most mixed with transparent), so a Site with no look is greyscale.
  it.each(componentRegistry.all().map((d) => [d.type, d] as const))("gives %s base CSS no colour of its own", (_, definition) => {
    const css = (definition.css ?? "").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(css).not.toMatch(/#[0-9a-f]{3,8}\b/i);
    expect(css).not.toMatch(/\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch)\(/i);
    for (const [, value] of css.matchAll(/(?:^|[;{\s])(?:color|background(?:-color)?|border(?:-[a-z-]+)?|outline(?:-color)?|fill|stroke|box-shadow|text-shadow|caret-color|accent-color|text-decoration(?:-color)?)\s*:\s*([^;}]+)/g)) {
      expect(value, definition.type).not.toMatch(NAMED_COLOUR);
    }
  });
});

/** Colour keywords other than the colourless ones (transparent, currentColor, inherit and friends). */
const NAMED_COLOUR = /\b(?:white|black|red|green|blue|yellow|orange|purple|pink|gr[ae]y|silver|maroon|navy|teal|olive|lime|aqua|fuchsia|gold|crimson|tomato|coral|salmon|ivory|beige|tan|brown|indigo|violet|cyan|magenta)\b/i;

describe("the Component class names contract", () => {
  const docs = readFileSync(new URL("../../docs/site-css.md", import.meta.url), "utf8");

  it.each(componentRegistry.all().map((d) => [d.type, d] as const))("lists every class name of %s in docs/site-css.md", (_, definition) => {
    expect(definition.classNames.length, definition.type).toBeGreaterThan(0);
    for (const { selector } of definition.classNames) expect(docs, selector).toContain(`\`${selector}\``);
  });

  // A stray brace in one Component's CSS closes the components layer early, and the browser then drops the Theme (#82 shipped one).
  it.each(componentRegistry.all().map((d) => [d.type, d] as const))("gives %s base CSS a browser reads whole", (_, definition) => {
    expect(checkCustomCss(definition.css ?? "")).toMatchObject({ ok: true });
  });

  it.each(componentRegistry.all().map((d) => [d.type, d] as const))("keeps %s's base CSS to its own class names", (_, definition) => {
    const classes = [...(definition.css ?? "").matchAll(/\.([a-z][a-z0-9-]*)/g)].map((m) => m[1]);
    for (const name of classes) expect(name).toMatch(new RegExp(`^c-${definition.type}(?:__|--|$)|^bc-`));
  });
});
