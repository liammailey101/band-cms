import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenStaff, givenWorkspace } from "../../tests/fixtures";
import { pageRequestFor, saveListPageSize } from "./list-page-sizes";

const db = useTestDb({ beforeEach, afterAll });

describe("page size per list, per Staff member", () => {
  it("starts at 25 rows for tables and 48 pictures for grids", async () => {
    const workspace = await givenWorkspace(db);
    const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
    expect(await pageRequestFor(db, editor.id, "news", {})).toEqual({ page: 1, size: 25 });
    expect(await pageRequestFor(db, editor.id, "media", { page: "3" })).toEqual({ page: 3, size: 48 });
  });

  it("remembers a chosen size for that list only, and for that Staff member only", async () => {
    const workspace = await givenWorkspace(db);
    const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
    const other = await givenStaff(db, { workspaceId: workspace.id, email: "other@x.test" });
    await saveListPageSize(db, editor.id, "news", 50);
    await saveListPageSize(db, editor.id, "media", 96);
    expect(await pageRequestFor(db, editor.id, "news", {})).toMatchObject({ size: 50 });
    expect(await pageRequestFor(db, editor.id, "gigs", {})).toMatchObject({ size: 25 });
    expect(await pageRequestFor(db, editor.id, "media", {})).toMatchObject({ size: 96 });
    expect(await pageRequestFor(db, other.id, "news", {})).toMatchObject({ size: 25 });
  });

  it("refuses a size the list does not offer", async () => {
    const workspace = await givenWorkspace(db);
    const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
    await expect(saveListPageSize(db, editor.id, "news", 48)).rejects.toMatchObject({ code: "page-size-invalid" });
    await expect(saveListPageSize(db, editor.id, "media", 25)).rejects.toMatchObject({ code: "page-size-invalid" });
  });
});
