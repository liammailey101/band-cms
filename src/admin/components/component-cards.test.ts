import { describe, expect, it } from "vitest";
import { componentRegistry } from "../../components/registry";
import { componentIcon, componentSummary, ICONS } from "./component-cards";

describe("Page builder cards", () => {
  it("give every Component in the library an icon of its kind", () => {
    expect(componentIcon("gig-upcoming")).toBe(componentIcon("gig-archive"));
    expect(componentIcon("gig-upcoming")).not.toBe(componentIcon("news-list"));
    expect(componentIcon("something-new").displayName).toMatch(/Puzzle/);
    for (const definition of componentRegistry.all()) expect(componentIcon(definition.type).displayName, definition.type).not.toMatch(/Puzzle/);
  });

  it("have no icon rule that no Component uses", () => {
    const types = componentRegistry.all().map((d) => d.type);
    expect(ICONS.map(([prefix]) => prefix).filter((prefix) => !types.some((t) => t.startsWith(prefix)))).toEqual([]);
  });

  it("sum a Component up by the first words typed into it, else by what it is", () => {
    const richText = componentRegistry.get("rich-text")!;
    expect(componentSummary(richText, { blocks: [{ type: "paragraph", text: "Hello   there" }] })).toBe("Hello there");
    expect(componentSummary(richText, { blocks: [{ type: "paragraph", text: "x".repeat(200) }] })).toHaveLength(90);
    expect(componentSummary(richText, { blocks: [{ type: "heading", level: 1, text: "Tour" }, { type: "paragraph", text: "Dates" }] })).toBe("Tour Dates");
    expect(componentSummary(richText, { blocks: [{ type: "paragraph", text: "See [our tour](/tour-dates) now" }] })).toBe("See our tour now");
    const divider = componentRegistry.get("divider")!;
    expect(componentSummary(divider, {})).toBe(divider.description);
  });
});
