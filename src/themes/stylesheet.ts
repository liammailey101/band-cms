import { componentRegistry as library, type ComponentRegistry } from "../components/registry";
import { log } from "../observability/log";
import { checkCustomCss } from "./custom-css";
import { themeCss, type ThemeTokens } from "./tokens";

/**
 * The cascade layers of every Site's CSS, lowest first. A later layer always
 * wins over an earlier one, whatever the selectors' specificity, so customer
 * CSS beats Theme tokens, which beat Component base CSS, which beats the reset.
 */
export const CSS_LAYERS = ["reset", "components", "theme", "custom"] as const;

/** Reset and base styles: sensible defaults for plain elements, all from Theme tokens. */
const RESET_CSS = `*, *::before, *::after { box-sizing: border-box; }
body {
  margin: 0;
  background: var(--bc-color-background);
  color: var(--bc-color-text);
  font-family: var(--bc-font-body);
  line-height: 1.6;
  -webkit-text-size-adjust: 100%;
}
h1, h2, h3, h4, h5, h6 { font-family: var(--bc-font-heading); line-height: 1.2; margin: 0; }
p, ul, ol, figure, blockquote { margin: 0; }
img, video, svg { display: block; max-width: 100%; height: auto; }
a { color: var(--bc-color-link); }
:focus-visible { outline: 2px solid var(--bc-color-link); outline-offset: 2px; }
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

function layer(name: (typeof CSS_LAYERS)[number], css: string) {
  return `@layer ${name} {\n${css.trim()}\n}\n`;
}

/**
 * The whole stylesheet of one Site: layer order, reset, Component base CSS,
 * Theme tokens and customer CSS. Customer CSS was checked when saved; it is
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
  const custom = checkCustomCss(customCss);
  if (!custom.ok) log.warn("theme.custom_css_skipped", { reason: custom.reason, line: custom.line ?? null });
  const componentCss = registry
    .all()
    .map((definition) => definition.css?.trim())
    .filter(Boolean)
    .join("\n");
  return [
    `@layer ${CSS_LAYERS.join(", ")};`,
    layer("reset", RESET_CSS),
    layer("components", componentCss),
    themeCss(tokens),
    layer("custom", custom.ok ? custom.css : ""),
  ].join("\n");
}
