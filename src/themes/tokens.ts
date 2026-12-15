import { z } from "zod";
import { findFont, FONT_LIBRARY, fontStack, isDownloaded, SYSTEM_FONT_ID } from "./fonts";

/**
 * A Theme's design tokens (CONTEXT.md: Theme): the colours, fonts, spacing,
 * corner radius and button style every Component reads as `--bc-*` CSS
 * custom properties. The property names are a public contract: custom CSS
 * (#8) and Component CSS rely on them.
 */
const hex = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^#[0-9a-f]{6}$/);
const font = z.string().refine((id) => findFont(id) !== null);

const tokensSchema = z
  .object({
    background: hex,
    /** Behind each Page's own content, between header and footer; Themes saved before it existed use the page background. */
    contentBackground: hex.optional(),
    surface: hex,
    text: hex,
    /** Heading colour; Themes saved before it existed use the text colour. */
    headingText: hex.optional(),
    mutedText: hex,
    primary: hex,
    onPrimary: hex,
    link: hex,
    headingFont: font,
    bodyFont: font,
    /** The smallest spacing step, in px; larger steps are multiples of it. */
    spacing: z.coerce.number().int().min(2).max(16),
    /** Corner radius of buttons, cards and images, in px. */
    radius: z.coerce.number().int().min(0).max(32),
    buttonStyle: z.enum(["solid", "outline"]),
    /** Headings as typed, or in capitals. */
    headingCase: z.enum(["as-typed", "uppercase"]).default("as-typed"),
    /** Headings bold, or in the heading font's regular weight (for fonts that are already heavy, such as Anton). */
    headingWeight: z.enum(["bold", "regular"]).default("bold"),
    /** The widest the Site's content column grows, in px. */
    contentWidth: z.coerce.number().int().min(640).max(1600).default(1200),
  })
  .transform((t) => ({ ...t, contentBackground: t.contentBackground ?? t.background, headingText: t.headingText ?? t.text }));

export type ThemeTokens = z.output<typeof tokensSchema>;
export type TokenName = keyof ThemeTokens;

export const DEFAULT_TOKENS: ThemeTokens = {
  background: "#ffffff",
  contentBackground: "#ffffff",
  surface: "#f5f5f4",
  text: "#1c1917",
  headingText: "#1c1917",
  mutedText: "#57534e",
  primary: "#b91c1c",
  onPrimary: "#ffffff",
  link: "#1d4ed8",
  headingFont: SYSTEM_FONT_ID,
  bodyFont: SYSTEM_FONT_ID,
  spacing: 8,
  radius: 6,
  buttonStyle: "solid",
  headingCase: "as-typed",
  headingWeight: "bold",
  contentWidth: 1200,
};

/**
 * The tokens of every new Site (ADR 0014): plain greyscale, the platform's
 * fonts, square corners. A Site's look is written as custom CSS by the AI
 * site creator; until then the Site shows as a true wireframe. Every text
 * colour passes AA (4.5:1) on every background.
 */
export const WIREFRAME_TOKENS: ThemeTokens = {
  ...DEFAULT_TOKENS,
  background: "#ffffff",
  contentBackground: "#ffffff",
  surface: "#f2f2f2",
  text: "#1a1a1a",
  headingText: "#1a1a1a",
  mutedText: "#595959",
  primary: "#333333",
  onPrimary: "#ffffff",
  link: "#1a1a1a",
  radius: 0,
  buttonStyle: "solid",
};

export const TOKEN_NAMES = Object.keys(DEFAULT_TOKENS) as TokenName[];

export type TokensResult =
  | { ok: true; tokens: ThemeTokens }
  | { ok: false; problems: TokenProblem[] };

/** A token at fault (none when the stored tokens are not an object at all) and why. */
export type TokenProblem = { field?: TokenName; code: "theme-invalid" | "theme-contrast" };

/** WCAG AA: 4.5:1 for text. Each pair names the colour to change when it fails. */
const AA_TEXT = 4.5;
function contrastChecks(t: ThemeTokens): [TokenName, string, string][] {
  // Text, quiet text, links (and focus outlines, which use the link colour)
  // may sit on the page, on the content background or on a panel; outlined
  // buttons show the main colour as text there too.
  const onBackgrounds: TokenName[] = ["text", "headingText", "mutedText", "link", ...(isOutline(t) ? ["primary" as const] : [])];
  const backgrounds = [...new Set([t.background, t.contentBackground, t.surface])];
  return [
    ...onBackgrounds.flatMap((name) => backgrounds.map((background): [TokenName, string, string] => [name, t[name] as string, background])),
    ["onPrimary", t.onPrimary, t.primary],
  ];
}

function isOutline(t: ThemeTokens) {
  return t.buttonStyle === "outline";
}

/** Check stored or submitted tokens: valid values, and text colours readable at WCAG AA. */
export function parseTokens(input: unknown): TokensResult {
  const parsed = tokensSchema.safeParse(input);
  if (!parsed.success) {
    // Contrast is only measured once every colour is a real colour.
    const fields = new Set(parsed.error.issues.map((issue) => issue.path[0]));
    return { ok: false, problems: [...fields].map((name) => (isTokenName(name) ? { field: name, code: "theme-invalid" } : { code: "theme-invalid" })) };
  }
  const unreadable = new Set(contrastChecks(parsed.data).flatMap(([field, foreground, background]) => (contrastRatio(foreground, background) < AA_TEXT ? [field] : [])));
  if (unreadable.size > 0) return { ok: false, problems: [...unreadable].map((field) => ({ field, code: "theme-contrast" })) };
  return { ok: true, tokens: parsed.data };
}

const isTokenName = (name: unknown): name is TokenName => (TOKEN_NAMES as unknown[]).includes(name);

export function tokensFromForm(form: FormData): TokensResult {
  const raw: Record<string, unknown> = {};
  for (const name of TOKEN_NAMES) {
    const value = form.get(name);
    // A token left out of the form (one added since it was made) takes its default.
    raw[name] = value === null ? undefined : typeof value === "string" ? value : "";
  }
  return parseTokens(raw);
}

export function tokensToForm(tokens: ThemeTokens): Record<TokenName, string> {
  return Object.fromEntries(TOKEN_NAMES.map((name) => [name, String(tokens[name])])) as Record<TokenName, string>;
}

/** Stored tokens, or the defaults if they no longer pass (say, after a font left the library). */
export function tokensOrDefaults(stored: unknown): ThemeTokens {
  const parsed = tokensSchema.safeParse(stored);
  return parsed.success ? parsed.data : DEFAULT_TOKENS;
}

/** The WCAG 2 contrast ratio of two #rrggbb colours, from 1 to 21. */
export function contrastRatio(a: string, b: string) {
  const [lighter, darker] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (lighter + 0.05) / (darker + 0.05);
}

function luminance(color: string) {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(color.slice(i, i + 2), 16) / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

const SPACE_STEPS = [1, 2, 3, 4, 6, 8];

/** Properties whose values are made from other tokens (var(...)). */
const MADE_FROM_TOKENS = new Set(["--bc-button-background", "--bc-button-text", "--bc-button-border"]);

/**
 * The tokens as custom properties, in the `theme` cascade layer, on :root.
 * Those made from other tokens are set again on each Page's hooks element
 * (src/sites/page-hooks.ts), so tokens customer CSS sets for one Page or
 * section reach them.
 */
export function themeCss(t: ThemeTokens) {
  const outline = isOutline(t);
  const properties: [string, string][] = [
    ["--bc-color-background", t.background],
    ["--bc-color-content-background", t.contentBackground],
    ["--bc-color-surface", t.surface],
    ["--bc-color-text", t.text],
    ["--bc-color-heading", t.headingText],
    // Headings take the heading colour only where it differs from the text; boxes in another colour (a main-colour section) set it back to theirs.
    ...(t.headingText !== t.text ? [["--bc-heading-ink", t.headingText] as [string, string]] : []),
    ["--bc-color-muted-text", t.mutedText],
    ["--bc-color-primary", t.primary],
    ["--bc-color-on-primary", t.onPrimary],
    ["--bc-color-link", t.link],
    ["--bc-font-heading", fontStack(t.headingFont)],
    ["--bc-font-body", fontStack(t.bodyFont)],
    ...SPACE_STEPS.map((m, i): [string, string] => [`--bc-space-${i + 1}`, `${t.spacing * m}px`]),
    ["--bc-radius", `${t.radius}px`],
    ["--bc-heading-case", t.headingCase === "uppercase" ? "uppercase" : "none"],
    ["--bc-heading-weight", t.headingWeight === "regular" ? "400" : "700"],
    ["--bc-content-width", `${t.contentWidth}px`],
    ["--bc-button-background", outline ? "transparent" : "var(--bc-color-primary)"],
    ["--bc-button-text", outline ? "var(--bc-color-primary)" : "var(--bc-color-on-primary)"],
    ["--bc-button-border", "var(--bc-color-primary)"],
  ];
  const block = (selector: string, list: [string, string][]) => `  ${selector} {\n${list.map(([name, value]) => `    ${name}: ${value};`).join("\n")}\n  }\n`;
  // Made from other tokens: made again on each Page's hooks element, so a colour customer CSS sets there for one Page or section reaches them.
  const made = properties.filter(([name]) => MADE_FROM_TOKENS.has(name));
  return `@layer theme {\n${block(":root", properties)}${block(".bc-page", made)}}\n`;
}

/**
 * The font service stylesheet for the Theme's fonts, or null when it uses
 * only the system font: the two font tokens, plus any library font that the
 * Theme's custom CSS names in a `font-family` or `font` declaration (custom
 * CSS may not load fonts itself; the AI site creator sets fonts this way, ADR 0011).
 */
export function fontStylesheetUrl(t: ThemeTokens, origin: string, customCss = "") {
  const ids = [...new Set([t.headingFont, t.bodyFont, ...fontsNamedIn(customCss)])].filter(isDownloaded);
  if (ids.length === 0) return null;
  return `${origin}/css?family=${ids.map((id) => `${id}:400,700`).join("|")}&display=swap`;
}

/** Library fonts that CSS names in its `font-family` and `font` declarations, by id. */
export function fontsNamedIn(css: string): string[] {
  const declarations = [...css.matchAll(/(?:^|[;{\s])font(?:-family)?\s*:([^;}]*)/gi)].map((m) => m[1]!.toLowerCase());
  if (declarations.length === 0) return [];
  const named = (family: string) => {
    const f = family.toLowerCase();
    return declarations.some((d) => d.includes(`"${f}"`) || d.includes(`'${f}'`) || new RegExp(`(^|[,\\s/])\\s*${f.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*(,|!|$)`).test(d));
  };
  return FONT_LIBRARY.filter((font) => named(font.family)).map((font) => font.id);
}
