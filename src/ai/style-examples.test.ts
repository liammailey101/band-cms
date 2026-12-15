import { describe, expect, it } from "vitest";
import { checkCustomCss } from "../themes/custom-css";
import { designReference } from "./design-instructions";
import { STYLE_EXAMPLES, styleExampleTheme } from "./style-examples";

const reference = designReference({ templates: [], classNames: "", fonts: [] });

describe("Style examples", () => {
  it("keep the looks of the ten old Base templates, each its own id, with CSS the checker accepts", () => {
    expect(STYLE_EXAMPLES.map((e) => e.id).sort()).toEqual(
      ["bold-brand", "book-us", "dark-stage", "heritage", "live-film", "minimal-editorial", "photo-hero", "release-spotlight", "sidebar", "tour-poster"],
    );
    for (const example of STYLE_EXAMPLES) {
      expect(example.customCss.length).toBeGreaterThan(0);
      expect(checkCustomCss(styleExampleTheme(example.id).customCss).ok).toBe(true);
    }
  });

  it("go to the creator with every request, as hidden examples it studies rather than looks a customer picks", () => {
    expect(reference).toMatch(/Style examples/);
    for (const example of STYLE_EXAMPLES) {
      expect(reference).toContain(`${example.name}: ${example.description}`);
      expect(reference).toContain(example.customCss);
      // Its colours and fonts too, which its CSS reaches through the Theme's variables.
      for (const value of Object.values(example.tokens)) expect(reference).toContain(String(value));
    }
  });
});
