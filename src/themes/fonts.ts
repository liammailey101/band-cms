/**
 * The fonts a Theme may use: Google Fonts families, by the id the font
 * service knows them by, plus fonts already on visitors' devices (the system
 * font, and web-safe fonts such as Arial), which are never downloaded. Only these ids
 * are accepted, so a Theme can never inject anything into the CSS.
 */
export type ThemeFont = {
  id: string;
  family: string;
  fallback: "sans-serif" | "serif" | "monospace" | "cursive";
  /** For a font already on visitors' devices: its CSS font stack. Such fonts are never downloaded. */
  installed?: string;
};

export const SYSTEM_FONT_ID = "system";

export const FONT_LIBRARY: readonly ThemeFont[] = [
  { id: SYSTEM_FONT_ID, family: "System font", fallback: "sans-serif", installed: `system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif` },
  { id: "arial", family: "Arial (on every device)", fallback: "sans-serif", installed: "Arial, Helvetica, sans-serif" },
  { id: "inter", family: "Inter", fallback: "sans-serif" },
  { id: "roboto", family: "Roboto", fallback: "sans-serif" },
  { id: "open-sans", family: "Open Sans", fallback: "sans-serif" },
  { id: "lato", family: "Lato", fallback: "sans-serif" },
  { id: "montserrat", family: "Montserrat", fallback: "sans-serif" },
  { id: "poppins", family: "Poppins", fallback: "sans-serif" },
  { id: "raleway", family: "Raleway", fallback: "sans-serif" },
  { id: "work-sans", family: "Work Sans", fallback: "sans-serif" },
  { id: "dm-sans", family: "DM Sans", fallback: "sans-serif" },
  { id: "space-grotesk", family: "Space Grotesk", fallback: "sans-serif" },
  { id: "archivo", family: "Archivo", fallback: "sans-serif" },
  { id: "oswald", family: "Oswald", fallback: "sans-serif" },
  { id: "bebas-neue", family: "Bebas Neue", fallback: "sans-serif" },
  { id: "anton", family: "Anton", fallback: "sans-serif" },
  { id: "barlow-condensed", family: "Barlow Condensed", fallback: "sans-serif" },
  { id: "playfair-display", family: "Playfair Display", fallback: "serif" },
  { id: "merriweather", family: "Merriweather", fallback: "serif" },
  { id: "lora", family: "Lora", fallback: "serif" },
  { id: "libre-baskerville", family: "Libre Baskerville", fallback: "serif" },
  { id: "dm-serif-display", family: "DM Serif Display", fallback: "serif" },
  { id: "abril-fatface", family: "Abril Fatface", fallback: "serif" },
  { id: "space-mono", family: "Space Mono", fallback: "monospace" },
  { id: "ibm-plex-mono", family: "IBM Plex Mono", fallback: "monospace" },
  { id: "permanent-marker", family: "Permanent Marker", fallback: "cursive" },
  { id: "rock-salt", family: "Rock Salt", fallback: "cursive" },
];

export function findFont(id: string) {
  return FONT_LIBRARY.find((font) => font.id === id) ?? null;
}

/** The CSS font-family value for a library font. */
export function fontStack(id: string) {
  const font = findFont(id) ?? findFont(SYSTEM_FONT_ID)!;
  if (font.installed) return font.installed;
  return `"${font.family}", ${font.fallback}`;
}

/** Where the font stylesheets come from (Bunny Fonts by default: the Google Fonts catalogue without visitor logging). */
export function fontCssOrigin() {
  return process.env.FONT_CSS_ORIGIN ?? "https://fonts.bunny.net";
}

/** Whether the font comes from the font service (rather than visitors' own devices). */
export function isDownloaded(id: string) {
  return !findFont(id)?.installed;
}
