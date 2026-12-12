import { describe, expect, it } from "vitest";
import { bulkConfirmQuery, bulkResultQuery, readBulkConfirm, readBulkResult } from "./bulk-query";

const a = "11111111-1111-4111-8111-111111111111";
const b = "22222222-2222-4222-8222-222222222222";

describe("bulk actions in the address", () => {
  it("carry a confirmation back to the list, keeping its filters, with only real item ids", () => {
    const query = bulkConfirmQuery("delete", [a, b], "status=draft&page=2");
    expect(query).toBe(`status=draft&page=2&confirm=delete&ids=${a}%2C${b}`);
    expect(readBulkConfirm(Object.fromEntries(new URLSearchParams(query)), ["publish", "unpublish", "delete"])).toEqual({ action: "delete", ids: [a, b] });
    expect(readBulkConfirm({ confirm: "delete", ids: `${a},nonsense` }, ["delete"])).toEqual({ action: "delete", ids: [a] });
    expect(readBulkConfirm({ confirm: "explode", ids: a }, ["delete"])).toBeNull();
  });

  it("carry the result back: how many were done, and up to ten refused items with why", () => {
    const refused = Array.from({ length: 12 }, (_, i) => ({ name: `Gig ${i}`, code: "nothing-to-publish" as const }));
    const query = bulkResultQuery("publish", { done: 3, refused }, "sort=oldest");
    const read = readBulkResult(Object.fromEntries(new URLSearchParams(query)));
    expect(read).toMatchObject({ action: "publish", done: 3, refusedCount: 12 });
    expect(read!.refused).toHaveLength(10);
    expect(read!.refused[0]).toEqual({ name: "Gig 0", message: "There are no unpublished changes to publish." });
    expect(new URLSearchParams(query).get("sort")).toBe("oldest");
  });

  it("ignore a result it can't read, and codes that aren't ours", () => {
    expect(readBulkResult({ bulk: "publish", done: "x" })).toBeNull();
    expect(readBulkResult({ bulk: "publish", done: "1", refused: "not-json" })).toMatchObject({ done: 1, refused: [] });
  });
});
