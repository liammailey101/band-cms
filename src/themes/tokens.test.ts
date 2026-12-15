import { describe, expect, it } from "vitest";
import { contrastRatio, DEFAULT_TOKENS, fontsNamedIn, WIREFRAME_TOKENS, fontStylesheetUrl, parseTokens, themeCss, tokensFromForm, tokensToForm } from "./tokens";

function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
}

describe("design tokens", () => {
  it("default new Sites to plain greyscale that passes AA contrast, with the platform's fonts (ADR 0014)", () => {
    expect(parseTokens(WIREFRAME_TOKENS)).toEqual({ ok: true, tokens: WIREFRAME_TOKENS });
    for (const name of ["background", "contentBackground", "surface", "text", "headingText", "mutedText", "primary", "onPrimary", "link"] as const) {
      const [r, g, b] = [1, 3, 5].map((i) => WIREFRAME_TOKENS[name].slice(i, i + 2));
      expect([g, b], name).toEqual([r, r]);
    }
    expect(WIREFRAME_TOKENS).toMatchObject({ headingFont: DEFAULT_TOKENS.headingFont, bodyFont: DEFAULT_TOKENS.bodyFont, radius: 0 });
  });

  it("has defaults that meet WCAG AA contrast", () => {
    expect(parseTokens(DEFAULT_TOKENS)).toEqual({ ok: true, tokens: DEFAULT_TOKENS });
  });

  it("round-trips through the Theme form", () => {
    const edited = { ...tokensToForm(DEFAULT_TOKENS), primary: "#0B3D2E", headingFont: "playfair-display", radius: "0" };

    expect(tokensFromForm(form(edited))).toEqual({
      ok: true,
      tokens: { ...DEFAULT_TOKENS, primary: "#0b3d2e", headingFont: "playfair-display", radius: 0 },
    });
  });

  it("refuses colours that are not #rrggbb, fonts not in the library and sizes out of range", () => {
    const base = tokensToForm(DEFAULT_TOKENS);
    expect(tokensFromForm(form({ ...base, background: "red; } body { display: none" }))).toMatchObject({ ok: false, problems: [{ field: "background", code: "theme-invalid" }] });
    expect(tokensFromForm(form({ ...base, bodyFont: "Comic Sans" }))).toMatchObject({ ok: false, problems: [{ field: "bodyFont", code: "theme-invalid" }] });
    expect(tokensFromForm(form({ ...base, spacing: "99" }))).toMatchObject({ ok: false, problems: [{ field: "spacing", code: "theme-invalid" }] });
    expect(tokensFromForm(form({ ...base, buttonStyle: "glow" }))).toMatchObject({ ok: false, problems: [{ field: "buttonStyle", code: "theme-invalid" }] });
  });

  it("refuses colour pairs below WCAG AA contrast, naming the colour to change", () => {
    const base = tokensToForm(DEFAULT_TOKENS);

    expect(tokensFromForm(form({ ...base, text: "#bbbbbb" }))).toEqual({ ok: false, problems: [{ field: "text", code: "theme-contrast" }] });
    expect(tokensFromForm(form({ ...base, onPrimary: base.primary }))).toEqual({ ok: false, problems: [{ field: "onPrimary", code: "theme-contrast" }] });
    expect(tokensFromForm(form({ ...base, link: "#f0f0f0" }))).toEqual({ ok: false, problems: [{ field: "link", code: "theme-contrast" }] });
    // Quiet text must also be readable on panels, not only on the page background.
    expect(tokensFromForm(form({ ...base, mutedText: "#707070", surface: "#e7e5e4" }))).toEqual({ ok: false, problems: [{ field: "mutedText", code: "theme-contrast" }] });
  });

  it("names every token at fault, not just the first", () => {
    const base = tokensToForm(DEFAULT_TOKENS);
    expect(tokensFromForm(form({ ...base, background: "red", spacing: "99" }))).toEqual({
      ok: false,
      problems: [
        { field: "background", code: "theme-invalid" },
        { field: "spacing", code: "theme-invalid" },
      ],
    });
    // Text failing on both the page and panels is one problem with the text colour.
    expect(tokensFromForm(form({ ...base, text: "#eeeeee", link: "#f0f0f0" }))).toEqual({
      ok: false,
      problems: [
        { field: "text", code: "theme-contrast" },
        { field: "link", code: "theme-contrast" },
      ],
    });
  });

  it("reads Themes saved before heading colour, heading letters, content width and content background existed", () => {
    const { headingText: _h, headingCase: _c, contentWidth: _w, contentBackground: _b, ...older } = { ...DEFAULT_TOKENS, text: "#222222", background: "#fafafa" };
    expect(parseTokens(older)).toEqual({
      ok: true,
      tokens: { ...DEFAULT_TOKENS, text: "#222222", background: "#fafafa", contentBackground: "#fafafa", headingText: "#222222", headingCase: "as-typed", contentWidth: 1200 },
    });
  });

  it("checks text against the content background too", () => {
    const base = tokensToForm(DEFAULT_TOKENS);
    expect(tokensFromForm(form({ ...base, contentBackground: "#333333" }))).toEqual({
      ok: false,
      problems: ["text", "headingText", "mutedText", "link"].map((field) => ({ field, code: "theme-contrast" })),
    });
    const dark = { ...DEFAULT_TOKENS, background: "#0b0b0c", contentBackground: "#000000", surface: "#16161a", text: "#d4d4d0", headingText: "#f5f5f4", mutedText: "#a3a3a0", link: "#f2b705" };
    expect(parseTokens(dark)).toEqual({ ok: true, tokens: dark });
    expect(themeCss(dark)).toContain("--bc-color-content-background: #000000;");
  });

  it("checks the heading colour for contrast and the content width for range", () => {
    const base = tokensToForm(DEFAULT_TOKENS);
    expect(tokensFromForm(form({ ...base, headingText: "#eeeeee" }))).toEqual({ ok: false, problems: [{ field: "headingText", code: "theme-contrast" }] });
    expect(tokensFromForm(form({ ...base, contentWidth: "300" }))).toMatchObject({ ok: false, problems: [{ field: "contentWidth", code: "theme-invalid" }] });
    expect(tokensFromForm(form({ ...base, headingCase: "shouty" }))).toMatchObject({ ok: false, problems: [{ field: "headingCase", code: "theme-invalid" }] });
  });

  it("measures contrast as WCAG defines it", () => {
    expect(contrastRatio("#000000", "#ffffff")).toBeCloseTo(21, 5);
    expect(contrastRatio("#777777", "#ffffff")).toBeCloseTo(4.48, 2);
  });
});

describe("Theme CSS", () => {
  it("puts every token in the theme layer as a --bc- custom property", () => {
    const css = themeCss({ ...DEFAULT_TOKENS, primary: "#123456", spacing: 10, radius: 4, headingFont: "playfair-display" });

    expect(css.startsWith("@layer theme {")).toBe(true);
    expect(css).toContain("--bc-color-primary: #123456;");
    expect(css).toContain("--bc-space-1: 10px;");
    expect(css).toContain("--bc-space-6: 80px;");
    expect(css).toContain("--bc-radius: 4px;");
    expect(themeCss({ ...DEFAULT_TOKENS, headingText: "#000000", headingCase: "uppercase", contentWidth: 1152 })).toMatch(
      /--bc-color-heading: #000000;\s*--bc-heading-ink: #000000;[\s\S]*--bc-heading-case: uppercase;[\s\S]*--bc-content-width: 1152px;/,
    );
    // Same as the text: headings simply take the colour around them, as before.
    expect(themeCss(DEFAULT_TOKENS)).not.toContain("--bc-heading-ink");
    expect(themeCss(DEFAULT_TOKENS)).toContain("--bc-heading-weight: 700;");
    expect(themeCss({ ...DEFAULT_TOKENS, headingWeight: "regular" })).toContain("--bc-heading-weight: 400;");
    expect(css).toContain(`--bc-font-heading: "Playfair Display", serif;`);
  });

  it("makes the button colours again on each Page's hooks element, so a section's colour set there reaches its buttons", () => {
    // Customer CSS such as [data-section="news"] { --bc-color-primary: … } sets the colour on .bc-page;
    // the button colours are made from it there, while the Theme's own tokens stay on :root alone, so
    // customer CSS that sets them on :root still reaches the whole Page.
    const css = themeCss(DEFAULT_TOKENS);
    expect(css).toMatch(/:root \{\n    --bc-color-background:/);
    expect(css).toMatch(/\.bc-page \{\n    --bc-button-background: var\(--bc-color-primary\);\n    --bc-button-text: var\(--bc-color-on-primary\);\n    --bc-button-border: var\(--bc-color-primary\);\n  \}/);
    expect(css.slice(css.indexOf(".bc-page"))).not.toContain("--bc-color-primary:");
  });

  it("styles buttons solid or outlined", () => {
    expect(themeCss({ ...DEFAULT_TOKENS, buttonStyle: "solid" })).toContain("--bc-button-background: var(--bc-color-primary);");
    expect(themeCss({ ...DEFAULT_TOKENS, buttonStyle: "outline" })).toContain("--bc-button-background: transparent;");
  });

  it("asks the font service only for the fonts in use", () => {
    expect(fontStylesheetUrl(DEFAULT_TOKENS, "https://fonts.example")).toBeNull();
    expect(fontStylesheetUrl({ ...DEFAULT_TOKENS, headingFont: "playfair-display", bodyFont: "inter" }, "https://fonts.example")).toBe(
      "https://fonts.example/css?family=playfair-display:400,700|inter:400,700&display=swap",
    );
    expect(fontStylesheetUrl({ ...DEFAULT_TOKENS, headingFont: "inter", bodyFont: "inter" }, "https://fonts.example")).toBe(
      "https://fonts.example/css?family=inter:400,700&display=swap",
    );
    // Arial is already on visitors' devices: never downloaded.
    expect(fontStylesheetUrl({ ...DEFAULT_TOKENS, headingFont: "anton", bodyFont: "arial" }, "https://fonts.example")).toBe(
      "https://fonts.example/css?family=anton:400,700&display=swap",
    );
    expect(themeCss({ ...DEFAULT_TOKENS, bodyFont: "arial" })).toContain("--bc-font-body: Arial, Helvetica, sans-serif;");
  });

  it("also loads library fonts that the custom CSS names", () => {
    const css = `h1 { font-family: "Abril Fatface", serif; }\n.bc-nav { font: 700 1rem/1.2 Space Mono, monospace }\np { color: inter; }`;

    expect(fontsNamedIn(css)).toEqual(["abril-fatface", "space-mono"]);
    expect(fontStylesheetUrl(DEFAULT_TOKENS, "https://fonts.example", css)).toBe(
      "https://fonts.example/css?family=abril-fatface:400,700|space-mono:400,700&display=swap",
    );
  });

  it("ignores font names outside font declarations and unknown families", () => {
    expect(fontsNamedIn(`.lorem::after { content: "Lora"; } h2 { font-family: "Comic Neue", cursive; }`)).toEqual([]);
    expect(fontsNamedIn(`h2 { font-family: 'DM Serif Display' }`)).toEqual(["dm-serif-display"]);
  });
});
