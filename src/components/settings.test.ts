import { describe, expect, it } from "vitest";
import { z } from "zod";
import { defineComponent } from "./definition";
import { componentRegistry } from "./registry";
import { blocksFromText, textFromBlocks } from "./rich-text-format";
import { settingsFromForm, settingsToForm } from "./settings";

const quote = defineComponent({
  type: "test-quote",
  name: "Quote",
  description: "A test Component, not in the library.",
  schema: z.object({
    text: z.string().trim().min(1, "Write the quote."),
    stars: z.number().int().min(1).max(5),
    featured: z.boolean(),
    align: z.enum(["left", "centre"]),
  }),
  defaults: { text: "Brilliant", stars: 5, featured: false, align: "left" },
  fields: [
    { name: "text", label: "Quote", kind: "textarea" },
    { name: "stars", label: "Stars", kind: "number" },
    { name: "featured", label: "Featured", kind: "checkbox" },
    { name: "align", label: "Alignment", kind: "select", options: [{ value: "left", label: "Left" }, { value: "centre", label: "Centre" }] },
  ],
  classNames: [],
  render: () => null,
});

function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
}

describe("Component settings from a form", () => {
  it("reads each field by its kind and validates against the Component's schema", () => {
    const result = settingsFromForm(quote, form({ text: " Teenage kicks ", stars: "4", featured: "on", align: "centre" }));

    expect(result).toEqual({ ok: true, props: { text: "Teenage kicks", stars: 4, featured: true, align: "centre" } });
  });

  it("reads an unticked checkbox as false", () => {
    const result = settingsFromForm(quote, form({ text: "x", stars: "1", align: "left" }));

    expect(result).toMatchObject({ ok: true, props: { featured: false } });
  });

  it("refuses settings the schema rejects, naming every bad field in form order", () => {
    expect(settingsFromForm(quote, form({ text: "  ", stars: "3", align: "left" }))).toEqual({ ok: false, fields: ["text"] });
    expect(settingsFromForm(quote, form({ text: "x", stars: "9", align: "left" }))).toEqual({ ok: false, fields: ["stars"] });
    expect(settingsFromForm(quote, form({ text: "  ", stars: "9", align: "right" }))).toEqual({ ok: false, fields: ["text", "stars", "align"] });
  });

  it("fills a form from saved settings", () => {
    expect(settingsToForm(quote, { text: "Hi", stars: 2, featured: true, align: "left" })).toEqual({
      text: "Hi",
      stars: "2",
      featured: "on",
      align: "left",
    });
  });

  it("starts from the defaults when saved settings no longer fit the schema", () => {
    const richText = componentRegistry.get("rich-text")!;

    expect(() => settingsToForm(richText, { blocks: "saved by an older version" })).not.toThrow();
    expect(settingsToForm(richText, { blocks: "saved by an older version" })).toEqual(
      settingsToForm(richText, richText.defaults),
    );
  });
});

describe("rich text in a form", () => {
  it("turns paragraphs and # headings into blocks and back", () => {
    const text = "# The Undertones\n\nFrom Derry.\nSince 1975.\n\n## Tour\n\nOn the road.";
    const blocks = blocksFromText(text);

    expect(blocks).toEqual([
      { type: "heading", level: 1, text: "The Undertones" },
      { type: "paragraph", text: "From Derry.\nSince 1975." },
      { type: "heading", level: 2, text: "Tour" },
      { type: "paragraph", text: "On the road." },
    ]);
    expect(textFromBlocks(blocks)).toBe(text);
  });

  it("accepts Windows line endings and ignores extra blank lines", () => {
    expect(blocksFromText("One\r\n\r\n\r\nTwo")).toEqual([
      { type: "paragraph", text: "One" },
      { type: "paragraph", text: "Two" },
    ]);
  });
});

describe("the Component library", () => {
  it("holds Rich text, whose defaults pass its own schema", () => {
    const richText = componentRegistry.get("rich-text")!;

    expect(richText.name).toBe("Rich text");
    expect(richText.schema.safeParse(richText.defaults).success).toBe(true);
  });

  it("gives every Component a form field for each of its settings", () => {
    for (const definition of componentRegistry.all()) {
      expect(definition.schema.safeParse(definition.defaults).success, definition.type).toBe(true);
      const formValues = settingsToForm(definition, definition.defaults);
      expect(settingsFromForm(definition, form(formValues)), definition.type).toEqual({
        ok: true,
        props: definition.defaults,
      });
    }
  });
});
