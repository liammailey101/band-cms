import type { ComponentSpec } from "./component-specs";

/**
 * Site wireframes (CONTEXT.md, ADR 0014): the look-free structure around
 * every Page of a Site, its header, navigation and footer. Each is a Site
 * frame of library Components with ordinary settings, differing in how the
 * header is arranged; the AI site creator picks one per Design direction and
 * writes the look as custom CSS. Navigation is filled in from the Pages the
 * Site has (src/wireframes/wireframes.ts), so it is left out here.
 */
export type SiteWireframe = {
  id: string;
  name: string;
  /** What it is, for the creator choosing one and Designers swapping. */
  description: string;
  /** What kind of Site it suits, as a hint to the creator. */
  suits: string;
  /** The Home Page wireframe it is shown with unless another is chosen. */
  home: string;
  /** The header's settings (besides its navigation) and what else the frame holds. */
  header: Record<string, unknown>;
  footer: Record<string, unknown>;
};

export const SITE_WIREFRAMES: SiteWireframe[] = [
  {
    id: "top-bar",
    name: "Top bar",
    description: "Logo or name at one side, links at the other, folding into a Menu button on phones; links and social icons in the footer.",
    suits: "Most Sites",
    home: "hero-led",
    header: { arrangement: "bar" },
    footer: {},
  },
  {
    id: "centred-masthead",
    name: "Centred masthead",
    description: "Logo or name centred above a centred row of links, like a newspaper masthead.",
    suits: "Heritage and editorial Sites",
    home: "hero-led",
    header: { arrangement: "centred" },
    footer: {},
  },
  {
    id: "side-nav",
    name: "Side nav",
    description: "Name and links in a column down the left from tablet width, beside every Page; phones get a Menu button.",
    suits: "Archive-heavy and portfolio Sites",
    home: "hero-led",
    header: { arrangement: "side" },
    footer: {},
  },
  {
    id: "over-the-hero",
    name: "Over the hero",
    description: "On Pages that start with a big picture or video, the header sits over it; elsewhere a top bar.",
    suits: "Photo- or video-led Sites",
    home: "hero-led",
    header: { arrangement: "over-hero", width: "full" },
    footer: {},
  },
  {
    id: "minimal",
    name: "Minimal",
    description: "Only the logo or name and a Menu button, at every width; the links open in a full-screen menu.",
    suits: "Single-release campaigns",
    home: "hero-led",
    header: { arrangement: "menu", width: "full" },
    footer: {},
  },
];

/** A Site wireframe's frame: header (with the Site's navigation), the Page content, then the footer. */
export function siteFrame(wireframe: SiteWireframe, navigation: string, searchLink: string, footerLinks: string): ComponentSpec[] {
  return [
    { type: "header", props: { ...wireframe.header, navigation, searchLink } },
    { type: "page-content" },
    { type: "footer", props: { ...wireframe.footer, links: footerLinks } },
  ];
}
