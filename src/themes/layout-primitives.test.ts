import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { componentRegistry } from "../components/registry";
import { checkCustomCss } from "./custom-css";
import { LAYOUT_PRIMITIVES, LAYOUT_PRIMITIVES_CSS } from "./layout-primitives";
import { siteStylesheet } from "./stylesheet";
import { DEFAULT_TOKENS } from "./tokens";

describe("Layout primitives", () => {
  const docs = readFileSync(new URL("../../docs/site-css.md", import.meta.url), "utf8");

  it("are the eight Every Layout primitives, each a bc- class", () => {
    expect(LAYOUT_PRIMITIVES.map((p) => p.name)).toEqual(["Stack", "Cluster", "Sidebar", "Switcher", "Grid", "Cover", "Reel", "Center"]);
    for (const primitive of LAYOUT_PRIMITIVES) {
      expect(primitive.className).toMatch(/^bc-[a-z]+$/);
      expect(LAYOUT_PRIMITIVES_CSS, primitive.className).toContain(`.${primitive.className}`);
    }
  });

  it("are published in docs/site-css.md with the custom properties that tune them", () => {
    for (const primitive of LAYOUT_PRIMITIVES) {
      const row = docs.split("\n").find((line) => line.includes(`| \`.${primitive.className}\` |`));
      expect(row, primitive.className).toContain(` ${primitive.name} `);
      expect(row, primitive.className).toContain(primitive.description);
      for (const property of primitive.properties) {
        expect(row, property.name).toContain(`\`${property.name}\`: ${property.description}`);
        expect(LAYOUT_PRIMITIVES_CSS, property.name).toContain(`var(${property.name},`);
      }
    }
  });

  it("reflow by themselves, with no breakpoints, and never force a box wider than a 320px screen", () => {
    expect(LAYOUT_PRIMITIVES_CSS).not.toMatch(/@media/);
    // Any minimum item width is capped at the space there is.
    for (const minimum of LAYOUT_PRIMITIVES_CSS.match(/minmax\([^;]+/g) ?? []) expect(minimum).toMatch(/min\(/);
    expect(LAYOUT_PRIMITIVES_CSS).not.toMatch(/min-width:\s*\d/);
  });

  it("are look-free: layout only, no colours, fonts, borders or shadows", () => {
    expect(LAYOUT_PRIMITIVES_CSS).not.toMatch(/color|background|font|border|shadow|#[0-9a-f]{3,6}\b/i);
    expect(checkCustomCss(LAYOUT_PRIMITIVES_CSS)).toMatchObject({ ok: true });
  });

  it("come first in every Site's components layer, so Component CSS can build on them", () => {
    const css = siteStylesheet({ tokens: DEFAULT_TOKENS, registry: componentRegistry });
    const components = css.indexOf("@layer components {");
    expect(css.indexOf(".bc-stack")).toBeGreaterThan(components);
    expect(css.indexOf(".bc-stack")).toBeLessThan(css.indexOf(".c-", components));
  });
});
