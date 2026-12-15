import { NOT_FOUND_PATH } from "../sites/resolve-path";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { PageView } from "../components/page-view";
import { componentRegistry, mediaIdsOf } from "../components/registry";
import { placedComponents } from "../page-builder/page-builder";
import { parseUrlPattern } from "../content/url-pattern";
import { componentsOf, type ComponentSpec } from "./component-specs";
import { assembleWireframes, findPageWireframe, findSiteWireframe, PAGE_KINDS, PAGE_WIREFRAMES, pageWireframesFor, SITE_WIREFRAMES, type WireframeChoice } from "./wireframes";

/** Every kind that has a Page wireframe, with its first one. */
const everyKind: WireframeChoice["pages"] = [...new Set(PAGE_WIREFRAMES.map((w) => w.kind))].map((kind) => ({ kind, wireframe: pageWireframesFor(kind)[0].id }));

const typesIn = (specs: ComponentSpec[]): ComponentSpec[] => specs.flatMap((spec) => [spec, ...typesIn(spec.slots?.flat() ?? [])]);

describe("Site wireframes", () => {
  it("are the five the plan names, each with its own id", () => {
    expect(SITE_WIREFRAMES.map((w) => w.name)).toEqual(["Top bar", "Centred masthead", "Side nav", "Over the hero", "Minimal"]);
    expect(new Set(SITE_WIREFRAMES.map((w) => w.id)).size).toBe(SITE_WIREFRAMES.length);
    expect(findSiteWireframe("minimal")?.name).toBe("Minimal");
    expect(findSiteWireframe("nope")).toBeNull();
  });

  describe.each(SITE_WIREFRAMES.map((w) => [w.name, w] as const))("%s", (_, wireframe) => {
    const assembled = assembleWireframes({ site: wireframe.id, pages: everyKind });

    it("has a frame of header, the Page content and footer, with settings the Components accept", () => {
      const frame = componentsOf(assembled.frame);
      expect(frame.map((c) => c.type)).toEqual(["header", "page-content", "footer"]);
      for (const placed of frame) expect(componentRegistry.get(placed.type)!.schema.safeParse(placed.props).success, placed.type).toBe(true);
      expect(findPageWireframe(wireframe.home)?.kind).toBe("home");
    });

    it("gives every Page a skip link, a labelled main navigation, one main landmark and a footer", () => {
      const framed = [...placedComponents({ path: "/", title: "", seoTitle: null, seoDescription: null, components: componentsOf(assembled.frame) })];
      const html = renderToStaticMarkup(
        <PageView page={{ title: "Home", components: framed }} data={[{ name: "Sample Artist", logo: null, basePath: "/", leadsWithHero: false }, undefined, { social: [], year: 2026, name: "Sample Artist" }]} />,
      );
      expect(html).toMatch(/^<a class="bc-skip-link" href="#main">Skip to content<\/a>/);
      expect(html).toMatch(/<header class="c-header[^"]*">/);
      expect(html).toContain('<nav class="c-header__nav');
      expect(html).toContain('aria-label="Main"');
      expect(html.match(/<main /g)).toHaveLength(1);
      expect(html).toContain('<main id="main" class="c-page-content"');
      expect(html).toContain('<footer class="c-footer">');
      expect(html).toContain('<nav class="c-footer__nav" aria-label="Footer">');
    });

    it("is look-free: it sets no colours, fonts or CSS of its own", () => {
      expect(JSON.stringify(assembled.frame)).not.toMatch(/#[0-9a-f]{3,6}\b|font|colou?r/i);
    });
  });
});

describe("Page wireframes", () => {
  it("each have their own id and a kind the plan names", () => {
    expect(new Set(PAGE_WIREFRAMES.map((w) => w.id)).size).toBe(PAGE_WIREFRAMES.length);
    for (const wireframe of PAGE_WIREFRAMES) expect(Object.keys(PAGE_KINDS)).toContain(wireframe.kind);
  });

  describe.each(PAGE_WIREFRAMES.map((w) => [`${w.kind}: ${w.name}`, w] as const))("%s", (_, wireframe) => {
    const all = [wireframe.components, ...(wireframe.detail ? [wireframe.detail.layout.components] : [])];

    it("is built from library Components whose settings their schemas accept", () => {
      for (const specs of all) {
        for (const placed of componentsOf(specs)) {
          const definition = componentRegistry.get(placed.type);
          expect(definition, placed.type).toBeDefined();
          expect(definition!.schema.safeParse(placed.props).success, `${placed.type} ${JSON.stringify(placed.props)}`).toBe(true);
        }
      }
    });

    it("puts no Site chrome on the Page, and item Components only on its own Detail layout", () => {
      for (const placed of componentsOf(wireframe.components)) {
        expect(componentRegistry.get(placed.type)!.frame, placed.type).toBeUndefined();
        expect(componentRegistry.get(placed.type)!.detailOf, placed.type).toBeUndefined();
      }
      if (wireframe.detail) {
        expect(parseUrlPattern(wireframe.detail.layout.path)).toBe(wireframe.detail.layout.path);
        for (const placed of componentsOf(wireframe.detail.layout.components)) {
          const definition = componentRegistry.get(placed.type)!;
          expect(definition.frame).toBeUndefined();
          if (definition.detailOf) expect(definition.detailOf).toBe(wireframe.detail.contentType);
        }
      }
    });

    it("names no media, so nothing it makes can go live without alt text", () => {
      for (const specs of all) expect(mediaIdsOf({ components: componentsOf(specs) })).toEqual([]);
    });

    it("is look-free: no colours or fonts in its settings", () => {
      expect(JSON.stringify(all)).not.toMatch(/#[0-9a-f]{3,6}\b|font/i);
      for (const spec of typesIn(all.flat())) {
        expect(spec.props?.background ?? "none", spec.type).toBe("none");
      }
    });

    it("nests layout Components at most one level, as the Page builder allows", () => {
      for (const specs of all) {
        const placed = componentsOf(specs);
        const byId = new Map(placed.map((c) => [c.id, c]));
        for (const child of placed.filter((c) => c.parent)) {
          const parent = byId.get(child.parent!)!;
          if (parent.parent) expect(child.type).not.toMatch(/^(section|columns)$/);
          if (parent.type === "columns") expect(["section", "columns"]).not.toContain(child.type);
        }
      }
    });
  });
});

describe("Putting wireframes together as a Site", () => {
  it("puts the home Page first, each Page at its kind's address, and links every Page with a menu label in that order", () => {
    const site = assembleWireframes({ site: "top-bar", pages: [{ kind: "gigs", wireframe: "gigs-date-list" }, { kind: "news", wireframe: "news-card-grid" }, { kind: "search", wireframe: "search-page" }] });

    expect(site.pages.map((p) => [p.path, p.title])).toEqual([["/", "Home"], ["/gigs", "Gigs"], ["/news", "News"], ["/search", "Search"], ["/not-found", "Page not found"]]);
    const [header, , footer] = componentsOf(site.frame);
    expect(header.props).toMatchObject({ navigation: "Home | /\nGigs | /gigs\nNews | /news", searchLink: "/search", arrangement: "bar" });
    expect(footer.props.links).toBe("Search | /search\nPrivacy | /privacy\nCookies | /cookies\nAccessibility | /accessibility");
    expect(Object.keys(site.detailLayouts).sort()).toEqual(["gig", "news"]);
  });

  it("leaves out links to Pages the Site doesn't have", () => {
    const site = assembleWireframes({ site: "minimal", pages: [] });

    expect(site.pages.map((p) => p.path)).toEqual(["/", "/not-found"]);
    const home = componentsOf(site.pages[0].components);
    expect(home.find((c) => c.type === "news-latest")!.props.moreLink).toBe("");
    expect(componentsOf(site.frame)[0].props).toMatchObject({ searchLink: "", arrangement: "menu" });
  });

  it("always gives the Site its own Page not found, with a search box only when the Site has search", () => {
    const plain = assembleWireframes({ site: "top-bar", pages: [] });
    const notFound = plain.pages.find((p) => p.path === NOT_FOUND_PATH)!;
    expect(componentsOf(notFound.components).map((c) => c.type)).toEqual(["hero-banner", "rich-text"]);
    const searched = assembleWireframes({ site: "top-bar", pages: [{ kind: "search", wireframe: "search-page" }] });
    expect(componentsOf(searched.pages.find((p) => p.path === NOT_FOUND_PATH)!.components).map((c) => c.type)).toContain("search-box");
    expect(componentsOf(searched.frame)[0].props.navigation).not.toContain("not-found");
  });

  it("refuses an unknown wireframe, one of another kind, or a kind chosen twice", () => {
    expect(() => assembleWireframes({ site: "nope", pages: [] })).toThrow();
    expect(() => assembleWireframes({ site: "top-bar", pages: [{ kind: "news", wireframe: "gigs-date-list" }] })).toThrow();
    expect(() => assembleWireframes({ site: "top-bar", pages: [{ kind: "news", wireframe: "news-card-grid" }, { kind: "news", wireframe: "news-card-grid" }] })).toThrow();
  });
});
