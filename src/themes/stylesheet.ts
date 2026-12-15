import { CONSENT_CSS } from "../components/consent-banner";
import { PAGING_CSS } from "../components/paging";
import { componentRegistry as library, type ComponentRegistry } from "../components/registry";
import { log } from "../observability/log";
import { checkCustomCss } from "./custom-css";
import { LAYOUT_PRIMITIVES_CSS } from "./layout-primitives";
import { themeCss, type ThemeTokens } from "./tokens";

/**
 * The cascade layers of every Site's CSS, lowest first. A later layer always
 * wins over an earlier one, whatever the selectors' specificity, so customer
 * CSS beats Theme tokens, which beat Component base CSS (after the layout
 * primitives, src/themes/layout-primitives.ts), which beats the reset.
 */
export const CSS_LAYERS = ["reset", "components", "theme", "custom"] as const;

/** Reset and base styles: sensible defaults for plain elements, all from Theme tokens. Shared `bc-` classes for lists' pages come from src/components/paging.tsx. */
const RESET_CSS = `*, *::before, *::after { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--bc-color-background);
  color: var(--bc-color-text);
  font-family: var(--bc-font-body);
  line-height: 1.6;
  -webkit-text-size-adjust: 100%;
}
h1, h2, h3, h4, h5, h6 { font-family: var(--bc-font-heading); font-weight: var(--bc-heading-weight); color: var(--bc-heading-ink, inherit); text-transform: var(--bc-heading-case); line-height: 1.2; margin: 0; }
p, ul, ol, figure, blockquote { margin: 0; }
/* A quote in rich text: set in from a rule in the text colour. */
blockquote { padding-inline-start: var(--bc-space-3); border-inline-start: 3px solid currentColor; }
img, video, svg { display: block; max-width: 100%; height: auto; }
/* A library image's focal point (style="--bc-focus: 20% 75%") stays in view wherever Component CSS crops it. */
img { object-position: var(--bc-focus, 50% 50%); }
a { color: var(--bc-color-link); }
:focus-visible { outline: 2px solid var(--bc-color-link); outline-offset: 2px; }
/* Wraps each Page, Site frame included, with its hooks for customer CSS (data-page, data-section, data-item); adds no box of its own.
   Text colour and font are set again here, so a Page or section that changes those tokens changes its text. */
.bc-page { display: contents; color: var(--bc-color-text); font-family: var(--bc-font-body); }
.bc-skip-link {
  position: absolute;
  inset-inline-start: var(--bc-space-2);
  inset-block-start: var(--bc-space-2);
  z-index: 100;
  padding: var(--bc-space-1) var(--bc-space-2);
  background: var(--bc-color-background);
  color: var(--bc-color-link);
  transform: translateY(-200%);
}
.bc-skip-link:focus { transform: none; }
.bc-button {
  display: inline-block;
  padding: var(--bc-space-1) var(--bc-space-3);
  border: 2px solid var(--bc-button-border);
  border-radius: var(--bc-radius);
  background: var(--bc-button-background);
  color: var(--bc-button-text);
  font: inherit;
  font-weight: 700;
  text-decoration: none;
  cursor: pointer;
}
@media (prefers-reduced-motion: reduce) {
  *, *::before, *::after { animation-duration: 0.01ms !important; transition-duration: 0.01ms !important; scroll-behavior: auto !important; }
}`;

/** Checked custom CSS, remembered by content: Sites are served far more often than their CSS changes. */
const checkedCss = new Map<string, string>();
const CHECKED_CSS_LIMIT = 500;

/** Custom CSS fit to serve, or "" (logged once per distinct CSS) if it fails its check or the check itself fails. */
function checkedForServing(css: string): string {
  const known = checkedCss.get(css);
  if (known !== undefined) return known;
  let served = "";
  try {
    const result = checkCustomCss(css);
    if (result.ok) served = result.css;
    else log.warn("theme.custom_css_skipped", { reason: result.reason, line: result.line ?? null });
  } catch (error) {
    log.error("theme.custom_css_skipped", error, { reason: "check-failed" });
  }
  if (checkedCss.size >= CHECKED_CSS_LIMIT) checkedCss.delete(checkedCss.keys().next().value!);
  checkedCss.set(css, served);
  return served;
}

function layer(name: (typeof CSS_LAYERS)[number], css: string) {
  return `@layer ${name} {\n${css.trim()}\n}\n`;
}

/**
 * The whole stylesheet of one Site: layer order, reset, Component base CSS,
 * Theme tokens and custom CSS. Custom CSS was checked when saved; it is
 * checked again here, since a stray `}` would end its layer (and unlayered CSS
 * beats every layer). If it fails, the Site is served without it.
 */
export function siteStylesheet({
  tokens,
  registry = library,
  customCss = "",
}: {
  tokens: ThemeTokens;
  registry?: ComponentRegistry;
  customCss?: string;
}) {
  const custom = checkedForServing(customCss);
  const componentCss = registry
    .all()
    .map((definition) => definition.css?.trim())
    .filter(Boolean)
    .join("\n");
  return [
    `@layer ${CSS_LAYERS.join(", ")};`,
    layer("reset", `${RESET_CSS}\n${PAGING_CSS}\n${CONSENT_CSS}`),
    layer("components", `${LAYOUT_PRIMITIVES_CSS}\n${componentCss}`),
    themeCss(tokens),
    layer("custom", custom),
  ].join("\n");
}
