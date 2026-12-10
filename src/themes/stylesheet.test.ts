import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineComponent } from "../components/definition";
import { ComponentRegistry, componentRegistry } from "../components/registry";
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
  render: () => null,
});

describe("a Site's stylesheet", () => {
  it("declares the four cascade layers first, in their fixed order", () => {
    const css = siteStylesheet({ tokens: DEFAULT_TOKENS });

    expect(CSS_LAYERS).toEqual(["reset", "components", "theme", "custom"]);
    expect(css.split("\n")[0]).toBe("@layer reset, components, theme, custom;");
  });

  it("puts each part in its own layer: reset, every Component's base CSS, Theme tokens, customer CSS", () => {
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

  it("styles the library's Components from tokens only", () => {
    const css = siteStylesheet({ tokens: DEFAULT_TOKENS, registry: componentRegistry });
    const componentCss = css.slice(css.indexOf("@layer components {"), css.indexOf("@layer theme {"));

    expect(componentCss).toContain(".c-rich-text");
    expect(componentCss).not.toMatch(/#[0-9a-f]{3,6}\b/i);
  });
});
