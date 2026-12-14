import { describe, expect, it } from "vitest";
import { componentRegistry, mediaIdsOf } from "../components/registry";
import { parseUrlPattern } from "../content/url-pattern";
import { parseEnquiryFields, takesEnquiries } from "../forms/enquiry-fields";
import { checkCustomCss } from "../themes/custom-css";
import { parseTokens, themeCss } from "../themes/tokens";
import { BASE_TEMPLATES, componentsOf, findBaseTemplate } from "./base-templates";

describe("Base templates", () => {
  it("lists the templates, and nothing for an unknown or blank choice", () => {
    expect(BASE_TEMPLATES.map((t) => t.id)).toEqual(expect.arrayContaining(["photo-hero", "release-spotlight", "dark-stage", "tour-poster", "bold-brand", "minimal-editorial", "heritage", "book-us", "live-film", "sidebar"]));
    expect(new Set(BASE_TEMPLATES.map((t) => t.id)).size).toBe(BASE_TEMPLATES.length);
    expect(findBaseTemplate("photo-hero")?.name).toBe("Photo hero");
    expect(findBaseTemplate("")).toBeNull();
    expect(findBaseTemplate("blank")).toBeNull();
    expect(findBaseTemplate("nope")).toBeNull();
  });

  describe.each(BASE_TEMPLATES.map((t) => [t.name, t] as const))("%s", (_, template) => {
    it("has a Theme that passes today's checks", () => {
      expect(parseTokens(template.theme.tokens)).toMatchObject({ ok: true });
      expect(checkCustomCss(template.theme.customCss)).toMatchObject({ ok: true });
    });

    it("uses only Theme variables that exist (an unknown one silently drops the whole declaration)", () => {
      const defined = new Set(themeCss(template.theme.tokens).match(/--bc-[a-z0-9-]+(?=:)/g));
      for (const used of template.theme.customCss.match(/var\((--bc-[a-z0-9-]+)/g) ?? []) expect(defined, used).toContain(used.slice(4));
    });

    it("builds every Page from library Components whose settings their schemas accept", () => {
      const all = [{ components: template.frame }, ...template.pages, ...Object.values(template.detailLayouts)];
      for (const page of all) {
        for (const placed of componentsOf(page.components)) {
          const definition = componentRegistry.get(placed.type);
          expect(definition, placed.type).toBeDefined();
          expect(definition!.schema.safeParse(placed.props).success, `${placed.type} ${JSON.stringify(placed.props)}`).toBe(true);
        }
      }
    });

    it("puts Site chrome only on the frame, and item Components only on their own Detail layout", () => {
      const frameTypes = componentsOf(template.frame).map((c) => c.type);
      expect(frameTypes).toEqual(expect.arrayContaining(["header", "page-content", "footer"]));
      for (const page of template.pages) {
        for (const placed of componentsOf(page.components)) {
          expect(componentRegistry.get(placed.type)!.frame, placed.type).toBeUndefined();
          expect(componentRegistry.get(placed.type)!.detailOf, placed.type).toBeUndefined();
        }
      }
      for (const [type, layout] of Object.entries(template.detailLayouts)) {
        expect(parseUrlPattern(layout.path)).toBe(layout.path);
        for (const placed of componentsOf(layout.components)) {
          const definition = componentRegistry.get(placed.type)!;
          expect(definition.frame).toBeUndefined();
          if (definition.detailOf) expect(definition.detailOf).toBe(type);
        }
      }
    });

    it("names no media, so nothing it makes can go live without alt text", () => {
      for (const page of [{ components: template.frame }, ...template.pages, ...Object.values(template.detailLayouts)]) {
        expect(mediaIdsOf({ components: componentsOf(page.components) })).toEqual([]);
      }
    });

    it("has Page addresses the Page builder would accept", () => {
      for (const page of template.pages) expect(page.path).toMatch(/^\/(?:[a-z0-9]+(?:-[a-z0-9]+)*(?:\/[a-z0-9]+(?:-[a-z0-9]+)*)*)?$/);
    });

    it("has a home Page, distinct addresses, and navigation that only links to its own Pages", () => {
      const paths = template.pages.map((p) => p.path);
      expect(paths).toContain("/");
      expect(new Set(paths).size).toBe(paths.length);
      const header = componentsOf(template.frame).find((c) => c.type === "header")!;
      const linked = String(header.props.navigation).split("\n").map((line) => line.split("|")[1].trim());
      for (const href of linked) expect(paths).toContain(href);
    });

    it("links only to its own Pages from buttons and more links", () => {
      const paths = template.pages.map((p) => p.path);
      for (const page of template.pages) {
        for (const placed of componentsOf(page.components)) {
          for (const key of ["link", "secondLink", "moreLink", "buttonLink"]) {
            const href = placed.props[key];
            if (typeof href === "string" && href.startsWith("/")) expect(paths, `${placed.type} ${key}`).toContain(href);
          }
        }
      }
    });

    it("nests layout Components at most one level, as the Page builder allows", () => {
      for (const page of template.pages) {
        const placed = componentsOf(page.components);
        const byId = new Map(placed.map((c) => [c.id, c]));
        for (const child of placed.filter((c) => c.parent)) {
          const parent = byId.get(child.parent!)!;
          if (parent.parent) expect(child.type, "inside Columns inside a Section").not.toMatch(/^(section|columns)$/);
          if (parent.type === "columns") expect(["section", "columns"]).not.toContain(child.type);
        }
      }
    });
  });

  it("Book us asks for bookings on the home Page and takes them with an Enquiry form at /book", () => {
    const bookUs = findBaseTemplate("book-us")!;
    const home = componentsOf(bookUs.pages.find((p) => p.path === "/")!.components);
    expect(home.slice(0, 2).map((c) => c.type)).toEqual(["artist-hero", "call-to-action"]);
    expect(home[1].props).toMatchObject({ label: "Price me a gig", link: "/book" });
    const form = componentsOf(bookUs.pages.find((p) => p.path === "/book")!.components).find((c) => c.type === "enquiry-form")!;
    expect(takesEnquiries(form.props as { sendTo: string; inboxOnly: boolean }), "shown with no address yet").toBe(true);
    expect(parseEnquiryFields(String(form.props.fields))?.map((f) => f.label)).toEqual(expect.arrayContaining(["Type of event", "Date of the event", "Venue and town"]));
    expect(bookUs.pages.map((p) => p.path)).toEqual(expect.arrayContaining(["/set-list", "/reviews"]));
  });
});
