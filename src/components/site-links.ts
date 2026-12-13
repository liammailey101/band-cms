/**
 * Links Designers type into navigation, footers and buttons: an address on
 * the Site ("/tour", "/news#latest", "#signup") or a secure web address
 * ("https://shop.example.com"), such as the band's existing store (Release
 * 1's shop is a link-out). Anything else, javascript: included, is refused.
 */

import { z } from "zod";

export type SiteLink = { label: string; href: string; external: boolean };

const SITE_PATH = /^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)?(?:#[A-Za-z][\w-]*)?$/;
const ANCHOR = /^#[A-Za-z][\w-]*$/;

/** The link a typed address makes, or null if it is neither a Site address nor a secure web address. */
export function linkTarget(raw: string): { href: string; external: boolean } | null {
  const text = raw.trim();
  if (SITE_PATH.test(text) || ANCHOR.test(text)) return { href: text, external: false };
  if (!/^https:\/\//i.test(text) || text.length > 2000) return null;
  try {
    const url = new URL(text);
    return url.protocol === "https:" && url.hostname.includes(".") && !url.username && !url.password
      ? { href: url.href, external: true }
      : null;
  } catch {
    return null;
  }
}

/**
 * Navigation typed one link per line as "Label | address", such as
 * "Tour | /tour" or "Shop | https://shop.example.com". Blank lines are
 * skipped. Returns null if any line is not a label and a valid address.
 */
export function parseLinkLines(text: string): SiteLink[] | null {
  const links: SiteLink[] = [];
  for (const line of text.split("\n")) {
    if (!line.trim()) continue;
    const bar = line.lastIndexOf("|");
    if (bar < 0) return null;
    const label = line.slice(0, bar).trim();
    const target = linkTarget(line.slice(bar + 1));
    if (!label || label.length > 60 || !target) return null;
    links.push({ label, ...target });
  }
  return links;
}

/** Whether a link points at the Page being shown, for `aria-current`. */
export function isCurrent(link: SiteLink, basePath: string) {
  return !link.external && link.href.split("#")[0] === basePath && !link.href.includes("#");
}

export const LINK_LINES_HINT =
  'One link per line, as "Label | address": an address on this Site such as /tour, or a full https:// address such as your existing online shop.';

/** A list Component's "see them all" link: "" for none, a path on the Site, such as /news, or an https address. */
export const moreLinkSchema = z
  .string()
  .trim()
  .max(200)
  .refine((v) => v === "" || /^\/(?!\/)/.test(v) || /^https:\/\//.test(v), "A path on the Site, such as /news, or an https address");

/** A setting holding one optional link: empty, an address on the Site, or a secure web address. */
export const optionalLinkSchema = z
  .string()
  .trim()
  .refine((text) => text === "" || linkTarget(text) !== null, "Use an address on this Site or a full https:// address.");

/** The hint under such a setting. */
export const LINK_HINT = "An address on this Site such as /tour, or a full https:// address such as your existing online shop.";
