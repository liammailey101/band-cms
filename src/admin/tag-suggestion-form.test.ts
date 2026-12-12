import { describe, expect, it } from "vitest";
import { SUGGESTION_FIELDS as F, tagChoicesFrom } from "./tag-suggestion-form";

const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";
const c = "33333333-3333-4333-8333-333333333333";

function formOf(entries: [string, string][]) {
  const form = new FormData();
  for (const [name, value] of entries) form.append(name, value);
  return form;
}

describe("reading the Suggested tags form", () => {
  it("takes each ticked item's tags with its group's added and removed tags, and leaves out unticked items and left-out groups", () => {
    const form = formOf([
      [F.ids, a],
      [F.ids, c],
      [F.tags(a), "Live, archive"],
      [F.group(a), "live"],
      [F.alt(a), " A singer "],
      [F.tags(b), "live"],
      [F.group(b), "live"],
      [F.add("live"), "1979"],
      [F.remove("live"), "archive"],
      [F.tags(c), "news"],
      [F.group(c), "news"],
      [F.skip("news"), "on"],
    ]);
    expect(tagChoicesFrom(form)).toEqual([{ mediaId: a, tags: ["live", "1979"], altText: "A singer" }]);
  });
});
