import { z } from "zod";
import { liveArtistProfile } from "../content/artist-profile";
import type { ArtistLink } from "../db/schema";
import { loadArtistMedia } from "../media/media";
import { brandIconPath } from "./brand-icons";
import { defineComponent, type ComponentContext } from "./definition";
import { HeaderMenu, type MenuLink } from "./header-menu";
import { resolveMedia, type ResolvedMedia } from "./media";
import { isCurrent, linkTarget, LINK_LINES_HINT, parseLinkLines } from "./site-links";

/**
 * Site chrome: the header with its navigation, the footer and the
 * announcement bar, which live in the Site frame (CONTEXT.md: Site frame)
 * and show around every Page; and social icons, which can go anywhere.
 */

const linkLines = z
  .string()
  .max(4000)
  .refine((text) => parseLinkLines(text) !== null, "Each line needs a label, a | and an address.");
const optionalLink = z
  .string()
  .trim()
  .refine((text) => text === "" || linkTarget(text) !== null, "Use an address on this Site or a full https:// address.");

/* ---------- Social icons ---------- */

const socialSchema = z.object({
  which: z.enum(["social", "supporter", "both"]),
  label: z.string().trim().min(1).max(100),
});
type SocialProps = z.infer<typeof socialSchema>;
type SocialData = ArtistLink[];

async function profileLinks(context: ComponentContext, which: SocialProps["which"]) {
  const profile = await liveArtistProfile(context.db, context.artistId);
  if (!profile) return [];
  return [...(which !== "supporter" ? profile.socialLinks : []), ...(which !== "social" ? profile.supporterLinks : [])];
}

/** The Artist's links as a row of icons, each named for screen readers. */
export function SocialIconList({ links, label }: { links: ArtistLink[]; label: string }) {
  if (links.length === 0) return null;
  return (
    <ul className="c-social-icons" aria-label={label}>
      {links.map((link, i) => (
        <li key={i} className="c-social-icons__item">
          <a href={link.url} className="c-social-icons__link">
            <svg className="c-social-icons__icon" viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" focusable="false">
              <path d={brandIconPath(link.url)} />
            </svg>
            <span className="bc-visually-hidden">{link.label}</span>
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
  load: (props, context) => profileLinks(context, props.which),
  classNames: [
    { selector: ".c-social-icons", description: "Social icons: the row of icons" },
    { selector: ".c-social-icons__item", description: "Social icons: one icon" },
    { selector: ".c-social-icons__link", description: "Social icons: an icon's link (at least 44px square)" },
    { selector: ".c-social-icons__icon", description: "Social icons: the icon itself (coloured with currentColor)" },
  ],
  css: `${SOCIAL_ICON_CSS}
.c-social-icons {
  max-width: 1200px;
  margin: var(--bc-space-3) auto;
  padding-inline: var(--bc-space-3);
}`,
  render: SocialIcons,
});

/* ---------- Header ---------- */

const headerSchema = z.object({
  navigation: linkLines,
  shopLabel: z.string().trim().max(60),
  shopLink: optionalLink,
  showLogo: z.boolean(),
  showName: z.boolean(),
});
type HeaderProps = z.infer<typeof headerSchema>;
type HeaderData = { name: string; logo: ResolvedMedia | null; basePath: string };

/** The Site header: the Artist's logo or name linking home, and the main navigation, with a shop link-out if set. */
export function Header({ navigation, shopLabel, shopLink, showLogo, showName, data }: HeaderProps & { data: HeaderData }) {
  const logo = showLogo ? data.logo : null;
  const links: MenuLink[] = (parseLinkLines(navigation) ?? []).map((link) => ({
    label: link.label,
    href: link.href,
    current: isCurrent(link, data.basePath),
    shop: false,
  }));
  const shop = shopLabel && shopLink ? linkTarget(shopLink) : null;
  if (shop) links.push({ label: shopLabel, href: shop.href, current: false, shop: true });
  return (
    <header className="c-header">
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
        {links.length > 0 ? <HeaderMenu links={links} label="Main" /> : null}
      </div>
    </header>
  );
}

export const headerComponent = defineComponent<HeaderProps, HeaderData>({
  type: "header",
  name: "Header",
  description: "The Artist's logo or name and the main navigation, folding into a menu button on phones. Site frame only.",
  schema: headerSchema,
  defaults: { navigation: "Home | /", shopLabel: "", shopLink: "", showLogo: true, showName: true },
  fields: [
    { name: "navigation", label: "Navigation", kind: "textarea", hint: LINK_LINES_HINT },
    { name: "shopLabel", label: "Shop link label", kind: "text", hint: "Optional, such as Shop. Shown last, picked out from the other links." },
    { name: "shopLink", label: "Shop link address", kind: "text", hint: "Your existing online shop, such as https://shop.example.com." },
    { name: "showLogo", label: "Show the logo from the Artist profile", kind: "checkbox" },
    { name: "showName", label: "Show the Artist's name", kind: "checkbox", hint: "Shown anyway when there is no logo." },
  ],
  frame: "once",
  async load(_, context) {
    const profile = await liveArtistProfile(context.db, context.artistId);
    const found = profile?.logo ? (await loadArtistMedia(context.db, context.artistId, [profile.logo])).get(profile.logo) : undefined;
    return { name: profile?.name ?? "", logo: found?.kind === "image" ? resolveMedia(found) : null, basePath: context.basePath };
  },
  classNames: [
    { selector: ".c-header", description: "Header: the whole header" },
    { selector: ".c-header__inner", description: "Header: its contents, side by side on wide screens" },
    { selector: ".c-header__brand", description: "Header: the logo and name, linking home" },
    { selector: ".c-header__logo", description: "Header: the logo" },
    { selector: ".c-header__name", description: "Header: the Artist's name" },
    { selector: ".c-header__nav", description: "Header: the navigation" },
    { selector: ".c-header__toggle", description: "Header: the Menu button on narrow screens" },
    { selector: ".c-header__links", description: "Header: the list of links" },
    { selector: ".c-header__item", description: "Header: one link's list item" },
    { selector: ".c-header__item--shop", description: "Header: the shop link's list item" },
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
  max-width: 1200px;
  margin-inline: auto;
  padding: var(--bc-space-2) var(--bc-space-3);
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
  font-weight: 700;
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
@media (min-width: 48em) {
  .c-header__toggle {
    display: none;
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
type FooterData = { social: ArtistLink[]; year: number; name: string };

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
    const profile = await liveArtistProfile(context.db, context.artistId);
    return {
      social: props.showSocial && profile ? [...profile.socialLinks, ...profile.supporterLinks] : [],
      year: Number(new Intl.DateTimeFormat("en-GB", { year: "numeric", timeZone: "Europe/London" }).format(context.now)),
      name: profile?.name ?? "",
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
  max-width: 1200px;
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
  link: optionalLink,
});
type AnnouncementProps = z.infer<typeof announcementSchema>;

/** A one-line message across the top of every Page, such as a new single or a tour, with an optional link. Empty, it shows nothing. */
export function AnnouncementBar({ message, linkLabel, link }: AnnouncementProps) {
  if (!message) return null;
  const target = link ? linkTarget(link) : null;
  return (
    <aside className="c-announcement-bar" aria-label="Announcement">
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
    </aside>
  );
}

export const announcementBarComponent = defineComponent<AnnouncementProps>({
  type: "announcement-bar",
  name: "Announcement bar",
  description: "A one-line message across the top of every Page, with an optional link. One per Site, in the Site frame.",
  schema: announcementSchema,
  defaults: { message: "", linkLabel: "", link: "" },
  fields: [
    { name: "message", label: "Message", kind: "text", hint: "Leave empty to hide the bar." },
    { name: "linkLabel", label: "Link label", kind: "text", hint: "Optional, such as Get tickets." },
    { name: "link", label: "Link address", kind: "text", hint: "An address on this Site such as /tour, or a full https:// address." },
  ],
  frame: "once",
  classNames: [
    { selector: ".c-announcement-bar", description: "Announcement bar: the whole bar" },
    { selector: ".c-announcement-bar__message", description: "Announcement bar: the message" },
    { selector: ".c-announcement-bar__link", description: "Announcement bar: its link" },
  ],
  css: `.c-announcement-bar {
  padding: var(--bc-space-1) var(--bc-space-3);
  background: var(--bc-color-primary);
  color: var(--bc-color-on-primary);
  text-align: center;
}
.c-announcement-bar__link {
  color: inherit;
  font-weight: 700;
}`,
  render: AnnouncementBar,
});
