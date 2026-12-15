import { z } from "zod";
import { musicGroup } from "../content/artist-structured-data";
import { jsonLdScript } from "../content/json-ld";
import { siteArtistProfile } from "../content/sample-artist";
import type { ArtistLink } from "../db/schema";
import { loadArtistMedia } from "../media/media";
import { brandIconPath } from "./brand-icons";
import { defineComponent, type ComponentContext } from "./definition";
import { AnnouncementDismiss } from "./announcement-dismiss";
import { ANNOUNCEMENT_STORAGE_KEY } from "./announcement-key";
import { HeaderMenu, type MenuLink } from "./header-menu";
import { PAGE_CONTENT_TYPE } from "./page-tree";
import { resolveMedia, type ResolvedMedia } from "./media";
import { isCurrent, linkTarget, LINK_LINES_HINT, optionalLinkSchema, parseLinkLines } from "./site-links";

/**
 * Site chrome: the header with its navigation, the footer and the
 * announcement bar, which live in the Site frame (CONTEXT.md: Site frame)
 * and show around every Page; and social icons, which can go anywhere.
 */

const linkLines = z
  .string()
  .max(4000)
  .refine((text) => parseLinkLines(text) !== null, "Each line needs a label, a | and an address.");

/* ---------- Social icons ---------- */

const socialSchema = z.object({
  which: z.enum(["social", "supporter", "both"]),
  label: z.string().trim().min(1).max(100),
});
type SocialProps = z.infer<typeof socialSchema>;
type SocialData = ArtistLink[];

/** The Artist's social links, supporter links or both, from its live profile. */
export async function artistLinks(context: ComponentContext, which: SocialProps["which"]) {
  const profile = await siteArtistProfile(context);
  if (!profile) return [];
  return [...(which !== "supporter" ? profile.socialLinks : []), ...(which !== "social" ? profile.supporterLinks : [])];
}

/**
 * The Artist's links as a row of icons, each named for screen readers.
 * `block` is the class name the list and its parts take (`__item`, `__link`,
 * `__icon`), so a Component showing icons styles them with its own names;
 * `newTab` opens the links in a new tab, saying so to screen readers.
 */
export function SocialIconList({ links, label, block = "c-social-icons", newTab = false }: { links: ArtistLink[]; label: string; block?: string; newTab?: boolean }) {
  if (links.length === 0) return null;
  return (
    <ul className={block} aria-label={label}>
      {links.map((link, i) => (
        <li key={i} className={`${block}__item`}>
          <a href={link.url} className={`${block}__link`} {...(newTab ? { target: "_blank", rel: "noopener" } : {})}>
            <svg className={`${block}__icon`} viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
              <path d={brandIconPath(link.url)} />
            </svg>
            <span className="bc-visually-hidden">{newTab ? `${link.label} (opens in a new tab)` : link.label}</span>
          </a>
        </li>
      ))}
    </ul>
  );
}

export function SocialIcons({ label, data }: SocialProps & { data: SocialData }) {
  return <SocialIconList links={data} label={label} />;
}

const SOCIAL_ICON_CSS = `.c-social-icons {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bc-space-1);
  padding: 0;
  list-style: none;
}
.c-social-icons__link {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  min-width: 44px;
  min-height: 44px;
  color: inherit;
}
.c-social-icons__icon {
  width: 24px;
  height: 24px;
  fill: currentColor;
}`;

export const socialIconsComponent = defineComponent<SocialProps, SocialData>({
  type: "social-icons",
  name: "Social icons",
  description: "The Artist's social links, supporter links (Patreon, Substack, Ko-fi...) or both, as icons, from its profile.",
  schema: socialSchema,
  defaults: { which: "both", label: "Follow us" },
  fields: [
    {
      name: "which",
      label: "Links",
      kind: "select",
      options: [
        { value: "social", label: "Social links" },
        { value: "supporter", label: "Supporter links" },
        { value: "both", label: "Both" },
      ],
    },
    { name: "label", label: "Name for screen readers", kind: "text", hint: "Read out before the icons, such as Follow us." },
  ],
  load: (props, context) => artistLinks(context, props.which),
  classNames: [
    { selector: ".c-social-icons", description: "Social icons: the row of icons" },
    { selector: ".c-social-icons__item", description: "Social icons: one icon" },
    { selector: ".c-social-icons__link", description: "Social icons: an icon's link (at least 44px square)" },
    { selector: ".c-social-icons__icon", description: "Social icons: the icon itself (coloured with currentColor)" },
  ],
  css: `${SOCIAL_ICON_CSS}
.c-social-icons {
  max-width: var(--bc-content-width);
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}`,
  render: SocialIcons,
});

/* ---------- Header ---------- */

/** The header arrangements Site wireframes use (ADR 0014). */
export const HEADER_ARRANGEMENTS = ["bar", "centred", "side", "over-hero", "menu"] as const;
type HeaderArrangement = (typeof HEADER_ARRANGEMENTS)[number];

const headerSchema = z.object({
  navigation: linkLines,
  shopLabel: z.string().trim().max(60),
  shopLink: optionalLinkSchema,
  showLogo: z.boolean(),
  showName: z.boolean(),
  // Added later: settings saved before them take these defaults.
  shopNewTab: z.boolean().default(false),
  searchLink: optionalLinkSchema.default(""),
  phoneMenu: z.enum(["list", "full-screen"]).default("list"),
  width: z.enum(["content", "full"]).default("content"),
  /** How the Site wireframe arranges it (ADR 0014). */
  arrangement: z.enum(HEADER_ARRANGEMENTS).default("bar"),
});
type HeaderProps = z.infer<typeof headerSchema>;
type HeaderData = { name: string; logo: ResolvedMedia | null; basePath: string; leadsWithHero: boolean };

/**
 * Whether a framed Page's own Components (src/sites/site-frame.ts puts them in the frame's
 * page-content) start with a hero picture for a header set Over the hero to sit over: the
 * Artist hero, or a Hero banner with a picture (not a Page's plain title band).
 */
export function leadsWithHero(components: readonly { type: string; parent?: number | null; props?: unknown }[]) {
  const holder = components.findIndex((c) => c.type === PAGE_CONTENT_TYPE && (c.parent ?? null) === null);
  const first = components.find((c) => holder >= 0 && c.parent === holder);
  return first?.type === "artist-hero" || (first?.type === "hero-banner" && Boolean((first.props as { image?: unknown } | undefined)?.image));
}

/** The header class for its arrangement: Over the hero only applies where the Page starts with a hero. */
function headerClass(arrangement: HeaderArrangement, width: "content" | "full", leadsWithHero: boolean) {
  const shown = arrangement === "over-hero" && !leadsWithHero ? "bar" : arrangement;
  return ["c-header", width === "full" ? "c-header--full" : "", shown === "bar" ? "" : `c-header--${shown}`].filter(Boolean).join(" ");
}

/** The Site header: the Artist's logo or name linking home, and the main navigation, with a shop link-out if set. */
export function Header({ navigation, shopLabel, shopLink, shopNewTab, searchLink, phoneMenu, width, arrangement, showLogo, showName, data }: HeaderProps & { data: HeaderData }) {
  const logo = showLogo ? data.logo : null;
  const links: MenuLink[] = (parseLinkLines(navigation) ?? []).map((link) => ({
    label: link.label,
    href: link.href,
    current: isCurrent(link, data.basePath),
    shop: false,
  }));
  const shop = shopLabel && shopLink ? linkTarget(shopLink) : null;
  if (shop) links.push({ label: shopLabel, href: shop.href, current: false, shop: true, newTab: shopNewTab });
  const search = searchLink ? linkTarget(searchLink) : null;
  if (search) links.push({ label: "Search", href: search.href, current: isCurrent({ label: "Search", ...search }, data.basePath), shop: false, search: true });
  return (
    <header className={headerClass(arrangement, width, data.leadsWithHero)}>
      <div className="c-header__inner">
        <a href="/" className="c-header__brand">
          {logo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img
              className="c-header__logo"
              src={logo.src}
              srcSet={logo.srcSet}
              sizes="12rem"
              alt={showName ? "" : `${data.name} home`}
              width={logo.width ?? undefined}
              height={logo.height ?? undefined}
            />
          ) : null}
          {showName || !logo ? <span className="c-header__name">{data.name}</span> : null}
        </a>
        {links.length > 0 ? (
          <HeaderMenu links={links} label="Main" fullScreen={phoneMenu === "full-screen" || arrangement === "menu"} alwaysFolded={arrangement === "menu"} />
        ) : null}
      </div>
    </header>
  );
}

export const headerComponent = defineComponent<HeaderProps, HeaderData>({
  type: "header",
  name: "Header",
  description: "The Artist's logo or name and the main navigation, folding into a menu button on phones. Site frame only.",
  schema: headerSchema,
  defaults: { navigation: "Home | /", shopLabel: "", shopLink: "", shopNewTab: false, searchLink: "", phoneMenu: "list", width: "content", arrangement: "bar", showLogo: true, showName: true },
  fields: [
    { name: "navigation", label: "Navigation", kind: "textarea", hint: LINK_LINES_HINT },
    { name: "shopLabel", label: "Shop link label", kind: "text", hint: "Optional, such as Shop. Shown last, picked out from the other links." },
    { name: "shopLink", label: "Shop link address", kind: "text", hint: "Your existing online shop, such as https://shop.example.com." },
    { name: "shopNewTab", label: "Open the shop in a new tab", kind: "checkbox", hint: "Screen readers are told it opens a new tab." },
    { name: "searchLink", label: "Search link address", kind: "text", hint: "Optional: the Page with your Search box, such as /search. Shown last, as a magnifying glass on wide screens." },
    {
      name: "phoneMenu",
      label: "Menu on phones",
      kind: "select",
      options: [
        { value: "list", label: "A list under the header" },
        { value: "full-screen", label: "A full-screen menu" },
      ],
    },
    {
      name: "width",
      label: "Width",
      kind: "select",
      options: [
        { value: "content", label: "In line with the content" },
        { value: "full", label: "Across the whole screen: logo at the far left, menu at the far right" },
      ],
    },
    {
      name: "arrangement",
      label: "Arrangement",
      kind: "select",
      options: [
        { value: "bar", label: "Top bar: logo at one side, links at the other" },
        { value: "centred", label: "Centred masthead: logo centred above a row of links" },
        { value: "side", label: "Side column: logo and links down the left on wide screens" },
        { value: "over-hero", label: "Over the hero: on Pages that start with a hero, the header sits over its picture" },
        { value: "menu", label: "Menu button only: links open in a full-screen menu at every width" },
      ],
    },
    { name: "showLogo", label: "Show the logo from the Artist profile", kind: "checkbox" },
    { name: "showName", label: "Show the Artist's name", kind: "checkbox", hint: "Shown anyway when there is no logo." },
  ],
  frame: "once",
  async load(_, context) {
    const profile = await siteArtistProfile(context);
    const found = profile?.logo ? (await loadArtistMedia(context.db, context.artistId, [profile.logo])).get(profile.logo) : undefined;
    return {
      name: profile?.name ?? "",
      logo: found?.kind === "image" ? resolveMedia(found) : null,
      basePath: context.basePath,
      leadsWithHero: leadsWithHero(context.pageComponents ?? []),
    };
  },
  classNames: [
    { selector: ".c-header", description: "Header: the whole header" },
    { selector: ".c-header--full", description: "Header: when it is set to go across the whole screen" },
    { selector: ".c-header--centred", description: "Header: arranged as a centred masthead, the logo above a centred row of links" },
    { selector: ".c-header--side", description: "Header: arranged as a column down the left of the Page from 64em" },
    { selector: ".c-header--over-hero", description: "Header: sitting over the hero picture that starts the Page (only on such Pages)" },
    { selector: ".c-header--menu", description: "Header: logo and Menu button only, the links in a full-screen menu at every width" },
    { selector: ".c-header__inner", description: "Header: its contents, side by side on wide screens" },
    { selector: ".c-header__brand", description: "Header: the logo and name, linking home" },
    { selector: ".c-header__logo", description: "Header: the logo" },
    { selector: ".c-header__name", description: "Header: the Artist's name" },
    { selector: ".c-header__nav", description: "Header: the navigation" },
    { selector: ".c-header__toggle", description: "Header: the Menu button on narrow screens" },
    { selector: ".c-header__links", description: "Header: the list of links" },
    { selector: ".c-header__item", description: "Header: one link's list item" },
    { selector: ".c-header__item--shop", description: "Header: the shop link's list item" },
    { selector: ".c-header__item--search", description: "Header: the search link's list item" },
    { selector: ".c-header__link--search", description: "Header: the search link" },
    { selector: ".c-header__search-icon", description: "Header: the search link's magnifying glass" },
    { selector: ".c-header__search-label", description: "Header: the search link's word Search (read out only, on wide screens)" },
    { selector: ".c-header__nav--full-screen", description: 'Header: the navigation when phones get a full-screen menu (its Menu button has [aria-expanded="true"] while open)' },
    { selector: ".c-header__link", description: "Header: one link ([aria-current] marks the Page shown)" },
  ],
  css: `.c-header {
  background: var(--bc-color-surface);
}
.c-header__inner {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: var(--bc-space-2);
  max-width: var(--bc-content-width);
  margin-inline: auto;
  padding: var(--bc-space-2) var(--bc-space-3);
}
.c-header--full .c-header__inner {
  max-width: none;
}
/* When the links don't fit beside the logo, they wrap under it but stay at the right. */
.c-header__nav {
  margin-inline-start: auto;
}
@media (min-width: 48em) {
  .c-header__links {
    justify-content: flex-end;
  }
}
.c-header__brand {
  display: inline-flex;
  align-items: center;
  gap: var(--bc-space-2);
  color: inherit;
  text-decoration: none;
}
.c-header__logo {
  max-height: 3rem;
  width: auto;
}
.c-header__name {
  font-family: var(--bc-font-heading);
  font-weight: var(--bc-heading-weight);
}
.c-header__toggle {
  min-height: 44px;
  padding: var(--bc-space-1) var(--bc-space-2);
  border: 2px solid currentColor;
  border-radius: var(--bc-radius);
  background: transparent;
  color: inherit;
  font: inherit;
  cursor: pointer;
}
.c-header__links {
  display: flex;
  flex-wrap: wrap;
  gap: var(--bc-space-1) var(--bc-space-3);
  padding: 0;
  list-style: none;
}
.c-header__link {
  display: inline-block;
  padding-block: var(--bc-space-1);
}
.c-header__link[aria-current="page"] {
  font-weight: 700;
}
.c-header__item--shop .c-header__link {
  padding-inline: var(--bc-space-2);
  border-radius: var(--bc-radius);
  background: var(--bc-button-background);
  color: var(--bc-button-text);
  text-decoration: none;
}
@media (max-width: 47.99em) {
  .c-header__nav {
    flex-basis: 100%;
  }
  .c-header__links {
    flex-direction: column;
    margin-block-start: var(--bc-space-1);
  }
  .c-header__links[data-open="false"] {
    display: none;
  }
}
.c-header__link--search {
  display: inline-flex;
  align-items: center;
  gap: var(--bc-space-1);
  justify-content: center;
  /* WCAG 2.2 target size: on wide screens the link is the icon alone, under 24px. */
  min-width: 24px;
  min-height: 24px;
}
.c-header__search-icon {
  width: 1.25em;
  height: 1.25em;
}
@media (max-width: 47.99em) {
  /* The open list covers the screen, so the Menu button can sit beside the logo. */
  .c-header__nav--full-screen {
    flex-basis: auto;
  }
  .c-header__nav--full-screen [aria-expanded="true"] + .c-header__links {
    position: fixed;
    inset: 0;
    z-index: 90;
    margin: 0;
    padding: calc(var(--bc-space-6) + 44px) var(--bc-space-3) var(--bc-space-4);
    overflow-y: auto;
    background: var(--bc-color-background);
    font-size: 1.5rem;
  }
  .c-header__nav--full-screen .c-header__toggle[aria-expanded="true"] {
    position: fixed;
    inset-block-start: var(--bc-space-2);
    inset-inline-end: var(--bc-space-3);
    z-index: 91;
  }
}
@media (min-width: 48em) {
  .c-header:not(.c-header--menu) .c-header__toggle {
    display: none;
  }
  .c-header__search-label {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
  }
}
/* Arrangements (Site wireframes, ADR 0014): layout only. */
.c-header--centred .c-header__inner {
  flex-direction: column;
  justify-content: center;
  text-align: center;
}
.c-header--centred .c-header__nav {
  margin-inline: auto;
}
.c-header--centred .c-header__links {
  justify-content: center;
}
.c-header--over-hero {
  position: absolute;
  inset-inline: 0;
  z-index: 10;
  background: color-mix(in srgb, var(--bc-color-background) 85%, transparent);
}
/* Menu button only: the links stay folded at every width, opening over the whole Page. */
.c-header--menu .c-header__nav {
  flex-basis: auto;
}
.c-header--menu .c-header__links[data-open="false"] {
  display: none;
}
.c-header--menu [aria-expanded="true"] + .c-header__links {
  position: fixed;
  inset: 0;
  z-index: 90;
  flex-direction: column;
  justify-content: flex-start;
  margin: 0;
  padding: calc(var(--bc-space-6) + 44px) var(--bc-space-3) var(--bc-space-4);
  overflow-y: auto;
  background: var(--bc-color-background);
  font-size: 1.5rem;
}
.c-header--menu .c-header__toggle[aria-expanded="true"] {
  position: fixed;
  inset-block-start: var(--bc-space-2);
  inset-inline-end: var(--bc-space-3);
  z-index: 91;
}
.c-header--menu .c-header__search-label {
  position: static;
  width: auto;
  height: auto;
  overflow: visible;
  clip-path: none;
}
/* Side column: from 64em the header runs down the left and the Page moves over beside it. */
@media (min-width: 64em) {
  body:has(.c-header--side) {
    padding-inline-start: 16rem;
  }
  .c-header--side {
    position: fixed;
    inset-block: 0;
    inset-inline-start: 0;
    z-index: 10;
    width: 16rem;
    overflow-y: auto;
  }
  .c-header--side .c-header__inner {
    flex-direction: column;
    align-items: stretch;
    justify-content: flex-start;
    gap: var(--bc-space-4);
    max-width: none;
    min-height: 100%;
    padding: var(--bc-space-4) var(--bc-space-3);
  }
  .c-header--side .c-header__nav {
    margin-inline-start: 0;
  }
  .c-header--side .c-header__links {
    flex-direction: column;
    justify-content: flex-start;
    gap: 0;
  }
}`,
  render: Header,
});

/* ---------- Footer ---------- */

const footerSchema = z.object({
  links: linkLines,
  text: z.string().trim().max(500),
  showSocial: z.boolean(),
});
type FooterProps = z.infer<typeof footerSchema>;
/** `group`: the Artist as JSON-LD (src/content/artist-structured-data.ts), or null with no profile. */
type FooterData = { social: ArtistLink[]; year: number; name: string; group: ReturnType<typeof musicGroup> | null };

/** The Site footer: links, social icons and a line of small print, where {year} becomes this year. */
export function Footer({ links, text, showSocial, data }: FooterProps & { data: FooterData }) {
  const items = parseLinkLines(links) ?? [];
  const smallPrint = text.replaceAll("{year}", String(data.year)).replaceAll("{name}", data.name);
  return (
    <footer className="c-footer">
      <div className="c-footer__inner">
        {items.length > 0 ? (
          <nav className="c-footer__nav" aria-label="Footer">
            <ul className="c-footer__links">
              {items.map((link, i) => (
                <li key={i}>
                  <a href={link.href} className="c-footer__link">
                    {link.label}
                  </a>
                </li>
              ))}
            </ul>
          </nav>
        ) : null}
        {showSocial ? <SocialIconList links={data.social} label="Follow us" /> : null}
        {smallPrint ? <p className="c-footer__text">{smallPrint}</p> : null}
      </div>
      {data.group ? <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: jsonLdScript(data.group) }} /> : null}
    </footer>
  );
}

export const footerComponent = defineComponent<FooterProps, FooterData>({
  type: "footer",
  name: "Footer",
  description: "Links, the Artist's social icons and a line of small print at the foot of every Page. Site frame only.",
  schema: footerSchema,
  defaults: { links: "", text: "© {year} {name}", showSocial: true },
  fields: [
    { name: "links", label: "Links", kind: "textarea", hint: `Optional. ${LINK_LINES_HINT}` },
    { name: "text", label: "Small print", kind: "text", hint: "{year} becomes this year and {name} the Artist's name." },
    { name: "showSocial", label: "Show social and supporter links as icons", kind: "checkbox" },
  ],
  frame: "once",
  async load(props, context) {
    const profile = await siteArtistProfile(context);
    return {
      social: props.showSocial && profile ? [...profile.socialLinks, ...profile.supporterLinks] : [],
      year: Number(new Intl.DateTimeFormat("en-GB", { year: "numeric", timeZone: "Europe/London" }).format(context.now)),
      name: profile?.name ?? "",
      group: profile ? musicGroup(profile) : null,
    };
  },
  classNames: [
    { selector: ".c-footer", description: "Footer: the whole footer" },
    { selector: ".c-footer__inner", description: "Footer: its contents" },
    { selector: ".c-footer__nav", description: "Footer: its links" },
    { selector: ".c-footer__links", description: "Footer: the list of links" },
    { selector: ".c-footer__link", description: "Footer: one link" },
    { selector: ".c-footer__text", description: "Footer: the small print" },
  ],
  css: `.c-footer {
  margin-block-start: var(--bc-space-6);
  background: var(--bc-color-surface);
}
.c-footer__inner {
  display: grid;
  gap: var(--bc-space-2);
  justify-items: center;
  max-width: var(--bc-content-width);
  margin-inline: auto;
  padding: var(--bc-space-4) var(--bc-space-3);
  text-align: center;
}
.c-footer__links {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--bc-space-1) var(--bc-space-3);
  padding: 0;
  list-style: none;
}
.c-footer__link {
  display: inline-block;
  padding-block: var(--bc-space-1);
}
.c-footer__text {
  color: var(--bc-color-muted-text);
}`,
  render: Footer,
});

/* ---------- Announcement bar ---------- */

const announcementSchema = z.object({
  message: z.string().trim().max(200),
  linkLabel: z.string().trim().max(60),
  link: optionalLinkSchema,
  // Added later: settings saved before it take this default.
  dismissable: z.boolean().default(false),
});
type AnnouncementProps = z.infer<typeof announcementSchema>;

/**
 * Hides a dismissed bar before the Page first paints, so it never flashes up.
 * The key is JSON with "<" escaped, so it can't end the script early.
 */
function hideIfDismissedScript(key: string) {
  const literal = JSON.stringify(key).replaceAll("<", "\\u003c");
  return `try{if(localStorage.getItem(${JSON.stringify(ANNOUNCEMENT_STORAGE_KEY)})===${literal})document.currentScript.previousElementSibling.hidden=true}catch(e){}`;
}

/** A one-line message across the top of every Page, such as a new single or a tour, with an optional link. Empty, it shows nothing. A dismissed bar stays hidden in that browser until its message or link changes. */
export function AnnouncementBar({ message, linkLabel, link, dismissable }: AnnouncementProps) {
  if (!message) return null;
  const target = link ? linkTarget(link) : null;
  const key = `${message}|${link}`;
  const bar = (
    <aside className="c-announcement-bar" aria-label="Announcement" suppressHydrationWarning={dismissable}>
      <p className="c-announcement-bar__message">
        {message}
        {target ? (
          <>
            {" "}
            <a href={target.href} className="c-announcement-bar__link">
              {linkLabel || "Find out more"}
            </a>
          </>
        ) : null}
      </p>
      {dismissable ? <AnnouncementDismiss storageKey={key} /> : null}
    </aside>
  );
  if (!dismissable) return bar;
  return (
    <>
      {bar}
      <script dangerouslySetInnerHTML={{ __html: hideIfDismissedScript(key) }} />
    </>
  );
}

export const announcementBarComponent = defineComponent<AnnouncementProps>({
  type: "announcement-bar",
  name: "Announcement bar",
  description: "A one-line message across the top of every Page, with an optional link. One per Site, in the Site frame.",
  schema: announcementSchema,
  defaults: { message: "", linkLabel: "", link: "", dismissable: false },
  fields: [
    { name: "message", label: "Message", kind: "text", hint: "Leave empty to hide the bar." },
    { name: "linkLabel", label: "Link label", kind: "text", hint: "Optional, such as Get tickets." },
    { name: "link", label: "Link address", kind: "text", hint: "An address on this Site such as /tour, or a full https:// address." },
    { name: "dismissable", label: "Visitors can close it", kind: "checkbox", hint: "It stays closed in their browser until you change the message or link." },
  ],
  frame: "once",
  classNames: [
    { selector: ".c-announcement-bar", description: "Announcement bar: the whole bar" },
    { selector: ".c-announcement-bar__message", description: "Announcement bar: the message" },
    { selector: ".c-announcement-bar__link", description: "Announcement bar: its link" },
    { selector: ".c-announcement-bar__close", description: "Announcement bar: its Close button, when visitors can close it" },
  ],
  css: `.c-announcement-bar {
  padding: var(--bc-space-1) var(--bc-space-3);
  background: var(--bc-color-primary);
  color: var(--bc-color-on-primary);
  --bc-heading-ink: currentColor;
  text-align: center;
}
.c-announcement-bar__link {
  color: inherit;
  font-weight: 700;
}
.c-announcement-bar:has(.c-announcement-bar__close) {
  position: relative;
  padding-inline-end: calc(44px + var(--bc-space-2));
}
.c-announcement-bar__close {
  position: absolute;
  inset-block-start: 50%;
  inset-inline-end: var(--bc-space-1);
  width: 44px;
  height: 44px;
  transform: translateY(-50%);
  border: 0;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 1.5rem;
  line-height: 1;
  cursor: pointer;
}`,
  render: AnnouncementBar,
});
