import postcss, { CssSyntaxError } from "postcss";

/**
 * Custom CSS (CONTEXT.md: Theme): free-form CSS a Designer writes for one
 * Site, emitted in the top cascade layer. It is checked before it is saved
 * and again before it is served, so a broken rule can never take a Site down
 * or escape its layer. It must:
 *
 * - read completely the way a browser reads it (strings end at a line
 *   break, braces inside strings, comments, url() and escapes don't count),
 *   and parse for postcss too;
 * - load no other stylesheets (`@import`) and point url() only at https
 *   addresses, data or paths on the Site;
 * - contain no `<`, which could end the page's style element, and nothing
 *   that runs script.
 */
export const CUSTOM_CSS_MAX_LENGTH = 50_000;

export type CustomCssProblem = "syntax" | "html" | "script" | "import" | "url" | "too-long";
export type CustomCssResult = { ok: true; css: string } | { ok: false; reason: CustomCssProblem; line?: number };

export function checkCustomCss(input: string): CustomCssResult {
  const css = input.trim() === "" ? "" : input.replace(/\r\n?|\f/g, "\n");
  if (css.length > CUSTOM_CSS_MAX_LENGTH) return { ok: false, reason: "too-long" };
  const fail = (reason: CustomCssProblem, index?: number): CustomCssResult => ({
    ok: false,
    reason,
    line: index === undefined ? undefined : css.slice(0, index).split("\n").length,
  });

  const angle = css.indexOf("<");
  if (angle >= 0) return fail("html", angle);

  const scanned = scan(css);
  if (!scanned.ok) return fail("syntax", scanned.index);

  let root: postcss.Root;
  try {
    root = postcss.parse(css);
  } catch (error) {
    if (error instanceof CssSyntaxError) return { ok: false, reason: "syntax", line: error.line };
    throw error;
  }
  let importLine: number | undefined | null = null;
  root.walkAtRules((rule) => {
    if (importLine === null && ["import", "charset", "namespace"].includes(rule.name.toLowerCase())) importLine = rule.source?.start?.line;
  });
  if (importLine !== null) return { ok: false, reason: "import", line: importLine };

  for (const url of scanned.urls) {
    if (!allowedUrl(unescape(url.value))) return fail("url", url.index);
  }
  const script = /javascript\s*:|vbscript\s*:|expression\s*\(|-moz-binding|behavior\s*:/i.exec(unescape(css));
  if (script) return fail("script", css.length === unescape(css).length ? script.index : undefined);

  return { ok: true, css };
}

/** https addresses, data, and paths relative to the Site; no other schemes. */
function allowedUrl(raw: string) {
  const url = raw.trim();
  const scheme = /^([a-z][a-z0-9+.-]*):/i.exec(url)?.[1]?.toLowerCase();
  return scheme === undefined || scheme === "https" || scheme === "data";
}

/** CSS escapes (`\73`, `\}`) replaced by the characters they stand for. */
function unescape(text: string) {
  return text
    .replace(/\\([0-9a-f]{1,6})[ \t\n]?/gi, (_, hex: string) => String.fromCodePoint(Math.min(parseInt(hex, 16), 0x10ffff) || 0xfffd))
    .replace(/\\(.)/g, "$1");
}

type ScanResult = { ok: true; urls: { value: string; index: number }[] } | { ok: false; index: number };

const CLOSERS: Record<string, string> = { "}": "{", ")": "(", "]": "[" };

/**
 * Walk the CSS as a browser tokenises it (CSS Syntax Level 3), refusing
 * anything a browser would read differently from a parser: an unclosed
 * comment, string or url(), a line break inside a string, an escape before a
 * line break, or brackets that don't pair up.
 */
function scan(css: string): ScanResult {
  const urls: { value: string; index: number }[] = [];
  const open: { char: string; index: number }[] = [];
  let i = 0;

  const readString = (start: number): number => {
    const quote = css[start];
    let j = start + 1;
    while (j < css.length) {
      const c = css[j];
      if (c === quote) return j + 1;
      if (c === "\n") return -1;
      j += c === "\\" ? 2 : 1;
    }
    return -1;
  };

  while (i < css.length) {
    const c = css[i];
    if (c === "/" && css[i + 1] === "*") {
      const end = css.indexOf("*/", i + 2);
      if (end < 0) return { ok: false, index: i };
      i = end + 2;
    } else if (c === '"' || c === "'") {
      const end = readString(i);
      if (end < 0) return { ok: false, index: i };
      i = end;
    } else if (c === "\\") {
      if (i + 1 >= css.length || css[i + 1] === "\n") return { ok: false, index: i };
      i += 2;
    } else if (/^url\(/i.test(css.slice(i, i + 4)) && !/[\w-]/.test(css[i - 1] ?? "")) {
      let j = i + 4;
      while (/[ \t\n]/.test(css[j] ?? "")) j++;
      if (css[j] === '"' || css[j] === "'") {
        // A url() with a quoted address is an ordinary function holding a string.
        const end = readString(j);
        if (end < 0) return { ok: false, index: j };
        urls.push({ value: css.slice(j + 1, end - 1), index: i });
        open.push({ char: "(", index: i });
        i = end;
      } else {
        // An unquoted url() runs to the next ")", whatever it holds.
        let k = j;
        while (k < css.length && css[k] !== ")") {
          if (css[k] === "\\") {
            if (css[k + 1] === "\n" || k + 1 >= css.length) return { ok: false, index: k };
            k += 2;
          } else k++;
        }
        if (k >= css.length) return { ok: false, index: i };
        const value = css.slice(j, k);
        if (/["'(\s]/.test(value.trim())) return { ok: false, index: i };
        urls.push({ value, index: i });
        i = k + 1;
      }
    } else if (c === "{" || c === "(" || c === "[") {
      open.push({ char: c, index: i });
      i++;
    } else if (c in CLOSERS) {
      if (open.pop()?.char !== CLOSERS[c]) return { ok: false, index: i };
      i++;
    } else {
      i++;
    }
  }
  if (open.length > 0) return { ok: false, index: open[open.length - 1].index };
  return { ok: true, urls };
}
