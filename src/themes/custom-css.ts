import postcss, { CssSyntaxError } from "postcss";

/**
 * Customer CSS (CONTEXT.md: Theme): free-form CSS a Designer writes for one
 * Site, emitted in the top cascade layer. It is checked before it is saved
 * and again before it is served, so a broken rule can never take a Site
 * down or escape its layer: it must parse completely (balanced braces,
 * closed comments and strings), may not load other stylesheets, and may not
 * contain `<`, which could end the page's style element.
 */
export const CUSTOM_CSS_MAX_LENGTH = 50_000;

export type CustomCssProblem = "syntax" | "html" | "script" | "import" | "too-long";
export type CustomCssResult = { ok: true; css: string } | { ok: false; reason: CustomCssProblem; line?: number };

export function checkCustomCss(input: string): CustomCssResult {
  const css = input.trim() === "" ? "" : input.replace(/\r\n?/g, "\n");
  if (css.length > CUSTOM_CSS_MAX_LENGTH) return { ok: false, reason: "too-long" };

  const angle = css.indexOf("<");
  if (angle >= 0) return { ok: false, reason: "html", line: lineOf(css, angle) };

  let root: postcss.Root;
  try {
    root = postcss.parse(css);
  } catch (error) {
    if (error instanceof CssSyntaxError) return { ok: false, reason: "syntax", line: error.line };
    throw error;
  }

  let problem: CustomCssResult | null = null;
  root.walkAtRules((rule) => {
    if (!problem && ["import", "charset", "namespace"].includes(rule.name.toLowerCase())) {
      problem = { ok: false, reason: "import", line: rule.source?.start?.line };
    }
  });
  if (problem) return problem;
  const script = /javascript\s*:|expression\s*\(|-moz-binding/i.exec(css);
  if (script) return { ok: false, reason: "script", line: lineOf(css, script.index) };

  return { ok: true, css };
}

function lineOf(text: string, index: number) {
  return text.slice(0, index).split("\n").length;
}
