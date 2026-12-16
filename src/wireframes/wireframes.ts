import type { ContentType } from "../db/schema";
import { LEGAL_PATHS } from "../sites/legal-documents";
import { type ComponentSpec, type WireframePage } from "./component-specs";
import { PAGE_KINDS, PAGE_WIREFRAMES, type PageKind, type PageWireframe } from "./page-wireframes";
import { siteFrame, SITE_WIREFRAMES, type SiteWireframe } from "./site-wireframes";

export { PAGE_KINDS, PAGE_WIREFRAMES, SITE_WIREFRAMES, type PageKind, type PageWireframe, type SiteWireframe };

/**
 * Which wireframes a Site is built from (ADR 0014): one Site wireframe, and a
 * Page wireframe for each Page, in menu order. The home Page always comes
 * first, from the Site wireframe's own Home wireframe if none is chosen.
 */
export type WireframeChoice = { site: string; pages: { kind: PageKind; wireframe: string }[] };

/** Everything a choice of wireframes makes: the Site frame, the Pages and each Content type's Detail layout. */
export type AssembledSite = { frame: ComponentSpec[]; pages: (WireframePage & { wireframe: string })[]; detailLayouts: Partial<Record<ContentType, WireframePage>> };

export const findSiteWireframe = (id: string): SiteWireframe | null => SITE_WIREFRAMES.find((w) => w.id === id) ?? null;
export const findPageWireframe = (id: string): PageWireframe | null => PAGE_WIREFRAMES.find((w) => w.id === id) ?? null;
export const pageWireframesFor = (kind: PageKind): PageWireframe[] => PAGE_WIREFRAMES.filter((w) => w.kind === kind);

/** The kinds of Page a Site added from the Artist screen gets, besides its home Page and Page not found. */
const DEFAULT_KINDS = ["news", "gigs", "releases", "photos", "videos", "about", "search"] as const satisfies readonly PageKind[];

/** What a Site added from the Artist screen is built from (the New Site wizard will choose instead): the Top bar Site wireframe and each kind's first Page wireframe. */
export const DEFAULT_WIREFRAMES: WireframeChoice = { site: "top-bar", pages: DEFAULT_KINDS.map((kind) => ({ kind, wireframe: pageWireframesFor(kind)[0].id })) };

/** The Pages a Site built from DEFAULT_WIREFRAMES shows in its menu, home first. */
export const DEFAULT_PAGES: { path: string; title: string }[] = (["home", ...DEFAULT_KINDS] as const).map((kind) => ({ path: PAGE_KINDS[kind].path, title: PAGE_KINDS[kind].title }));

/** Settings that link to one of the Site's own Pages; such a link to a Page the Site doesn't have is left empty. */
const LINK_SETTINGS = ["link", "secondLink", "moreLink", "buttonLink", "aboutPage"];
/** Settings a Component can't do without; a Component whose such link names a Page the Site doesn't have is left out. */
const NEEDED_LINKS = ["resultsPage"];

/** The generated Legal pages every Site has (src/sites/legal-documents.ts), linked from every footer. */
const FOOTER_LINKS = [`Privacy | ${LEGAL_PATHS.privacy}`, `Cookies | ${LEGAL_PATHS.cookies}`, `Accessibility | ${LEGAL_PATHS.accessibility}`];

/**
 * A wireframe's Components fitted to a Site with Pages at these addresses: a
 * link to a Page it doesn't have is left empty, and a Component that can't do
 * without such a Page is left out. `moved` first points links at the address
 * the Site has that kind of Page at, such as "/gigs" to "/tour-dates" (#301).
 */
export function keepLinksTo(paths: ReadonlySet<string>, moved: ReadonlyMap<string, string> = new Map()) {
  const linkTo = (key: string, value: unknown) => {
    if (![...LINK_SETTINGS, ...NEEDED_LINKS].includes(key) || typeof value !== "string" || !value.startsWith("/")) return value;
    const target = moved.get(value) ?? value;
    return paths.has(target) || NEEDED_LINKS.includes(key) ? target : "";
  };
  const hasNeededPages = (spec: ComponentSpec) => NEEDED_LINKS.every((key) => typeof spec.props?.[key] !== "string" || paths.has(linkTo(key, spec.props[key]) as string));
  const keepLinks = (specs: ComponentSpec[]): ComponentSpec[] =>
    specs.filter(hasNeededPages).map((spec) => ({
      ...spec,
      ...(spec.props ? { props: Object.fromEntries(Object.entries(spec.props).map(([key, value]) => [key, linkTo(key, value)])) } : {}),
      ...(spec.slots ? { slots: spec.slots.map(keepLinks) } : {}),
    }));
  return keepLinks;
}

/**
 * Put a choice of wireframes together as one Site: the Site wireframe's frame
 * with navigation to every Page that has a menu label, each chosen Page
 * wireframe at its kind's address, and their Detail layouts. Throws on an
 * unknown wireframe, one chosen for the wrong kind, or a kind chosen twice.
 */
export function assembleWireframes(choice: WireframeChoice): AssembledSite {
  const site = findSiteWireframe(choice.site);
  if (!site) throw new Error(`Unknown Site wireframe "${choice.site}"`);
  const chosen = choice.pages.map(({ kind, wireframe }) => {
    const found = findPageWireframe(wireframe);
    if (!found || found.kind !== kind) throw new Error(`"${wireframe}" is not a ${kind} Page wireframe`);
    return found;
  });
  if (!chosen.some((w) => w.kind === "home")) chosen.unshift(findPageWireframe(site.home)!);
  // Every Site has its own Page not found.
  if (!chosen.some((w) => w.kind === "not-found")) chosen.push(pageWireframesFor("not-found")[0]);
  const kinds = chosen.map((w) => w.kind);
  if (new Set(kinds).size !== kinds.length) throw new Error("Each kind of Page may be chosen once");
  // Home first, then the rest in the order chosen.
  chosen.sort((a, b) => Number(b.kind === "home") - Number(a.kind === "home"));

  const paths = new Set(chosen.map((w) => PAGE_KINDS[w.kind].path as string));
  const keepLinks = keepLinksTo(paths);

  const navigation = chosen.flatMap((w) => (PAGE_KINDS[w.kind].nav ? [`${PAGE_KINDS[w.kind].nav} | ${PAGE_KINDS[w.kind].path}`] : [])).join("\n");
  const search = paths.has(PAGE_KINDS.search.path) ? PAGE_KINDS.search.path : "";
  const footer = [...(search ? [`Search | ${search}`] : []), ...FOOTER_LINKS].join("\n");
  return {
    frame: siteFrame(site, navigation, search, footer),
    pages: chosen.map((w) => ({ path: PAGE_KINDS[w.kind].path, title: PAGE_KINDS[w.kind].title, components: keepLinks(w.components), wireframe: w.id })),
    detailLayouts: Object.fromEntries(chosen.flatMap((w) => (w.detail ? [[w.detail.contentType, { ...w.detail.layout, components: keepLinks(w.detail.layout.components) }]] : []))),
  };
}
