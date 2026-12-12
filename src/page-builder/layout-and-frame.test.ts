import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { loadPublishedFrame, loadPublishedPage } from "../sites/load-page";
import {
  addComponent,
  createPage,
  discardDraft,
  editablePage,
  listSitePages,
  loadPreviewPage,
  moveComponent,
  openSiteFrame,
  publishPage,
  removeComponent,
  updateComponent,
  updatePageSettings,
} from "./page-builder";

const db = useTestDb({ beforeEach, afterAll });

async function givenPage() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" });
  const page = await createPage(db, owner, site.id, { title: "Tour", slug: "tour" });
  return { owner, site, page };
}

type Owner = Awaited<ReturnType<typeof givenPage>>["owner"];
const types = async (owner: Owner, pageId: string) => (await editablePage(db, owner, pageId)).draft.components.map((c) => c.type);

describe("layout Components", () => {
  it("holds Components in a section and in each column, and keeps them there when published", async () => {
    const { owner, site, page } = await givenPage();
    const section = await addComponent(db, owner, page.id, "section");
    const columns = await addComponent(db, owner, page.id, "columns", { into: { parent: section, slot: 0 } });
    const left = await addComponent(db, owner, page.id, "rich-text", { into: { parent: columns, slot: 0 } });
    await addComponent(db, owner, page.id, "button", { into: { parent: columns, slot: 1 } });
    await addComponent(db, owner, page.id, "divider");

    const { draft } = await editablePage(db, owner, page.id);
    expect(draft.components.find((c) => c.id === left)).toMatchObject({ parent: columns, slot: 0 });

    await publishPage(db, owner, page.id);
    const live = await loadPublishedPage(db, site.id, "/tour");
    expect(live?.components.map(({ type, parent, slot }) => ({ type, parent, slot }))).toEqual([
      { type: "section", parent: null, slot: 0 },
      { type: "columns", parent: 0, slot: 0 },
      { type: "rich-text", parent: 1, slot: 0 },
      { type: "button", parent: 1, slot: 1 },
      { type: "divider", parent: null, slot: 0 },
    ]);

    // Editing again starts from the live Page with the same nesting, under fresh ids.
    await moveComponent(db, owner, page.id, (await editablePage(db, owner, page.id)).draft.components[4].id, "up");
    const preview = await loadPreviewPage(db, owner, page.id);
    expect(preview.components.map(({ type, parent, slot }) => ({ type, parent, slot }))).toEqual([
      { type: "divider", parent: null, slot: 0 },
      { type: "columns", parent: 4, slot: 0 },
      { type: "rich-text", parent: 1, slot: 0 },
      { type: "button", parent: 1, slot: 1 },
      { type: "section", parent: null, slot: 0 },
    ]);
  });

  it("lets only layout Components hold others, one level of layout deep", async () => {
    const { owner, page } = await givenPage();
    const text = await addComponent(db, owner, page.id, "rich-text");
    const section = await addComponent(db, owner, page.id, "section");
    const columns = await addComponent(db, owner, page.id, "columns");

    await expect(addComponent(db, owner, page.id, "image", { into: { parent: text, slot: 0 } })).rejects.toMatchObject({ code: "component-not-a-layout" });
    await expect(addComponent(db, owner, page.id, "section", { into: { parent: section, slot: 0 } })).rejects.toMatchObject({ code: "layout-not-allowed-here" });
    await expect(addComponent(db, owner, page.id, "columns", { into: { parent: columns, slot: 0 } })).rejects.toMatchObject({ code: "layout-not-allowed-here" });
    await expect(addComponent(db, owner, page.id, "section", { into: { parent: columns, slot: 1 } })).rejects.toMatchObject({ code: "layout-not-allowed-here" });
    await expect(addComponent(db, owner, page.id, "image", { into: { parent: columns, slot: 2 } })).rejects.toMatchObject({ code: "slot-not-found" });
    await expect(addComponent(db, owner, page.id, "image", { into: { parent: "nope", slot: 0 } })).rejects.toMatchObject({ code: "component-not-found" });
    expect(await types(owner, page.id)).toEqual(["rich-text", "section", "columns"]);
  });

  it("moves a Component only among those beside it in the same place", async () => {
    const { owner, page } = await givenPage();
    const columns = await addComponent(db, owner, page.id, "columns");
    const a = await addComponent(db, owner, page.id, "rich-text", { into: { parent: columns, slot: 0 } });
    await addComponent(db, owner, page.id, "image", { into: { parent: columns, slot: 1 } });
    const b = await addComponent(db, owner, page.id, "button", { into: { parent: columns, slot: 0 } });

    await moveComponent(db, owner, page.id, b, "up");
    expect(await types(owner, page.id)).toEqual(["columns", "button", "image", "rich-text"]);
    // Already first in its column: nothing to swap with, though the image is above it in the list.
    await moveComponent(db, owner, page.id, b, "up");
    await moveComponent(db, owner, page.id, a, "down");
    expect(await types(owner, page.id)).toEqual(["columns", "button", "image", "rich-text"]);
  });

  it("removes a layout Component with everything in it", async () => {
    const { owner, page } = await givenPage();
    const section = await addComponent(db, owner, page.id, "section");
    const columns = await addComponent(db, owner, page.id, "columns", { into: { parent: section, slot: 0 } });
    await addComponent(db, owner, page.id, "rich-text", { into: { parent: columns, slot: 1 } });
    await addComponent(db, owner, page.id, "spacer");

    await removeComponent(db, owner, page.id, section);
    expect(await types(owner, page.id)).toEqual(["spacer"]);
  });

  it("keeps Components in a removed column, showing them in the last column left", async () => {
    const { owner, page } = await givenPage();
    const columns = await addComponent(db, owner, page.id, "columns");
    const settings = new FormData();
    settings.set("count", "3");
    settings.set("widths", "equal");
    await updateComponent(db, owner, page.id, columns, settings);
    await addComponent(db, owner, page.id, "rich-text", { into: { parent: columns, slot: 2 } });
    settings.set("count", "2");
    await updateComponent(db, owner, page.id, columns, settings);

    const { draft } = await editablePage(db, owner, page.id);
    expect(draft.components[1]).toMatchObject({ type: "rich-text", slot: 2 });

    // It moves among what shows in the last column, and takes that column as its own.
    const button = await addComponent(db, owner, page.id, "button", { into: { parent: columns, slot: 1 } });
    await moveComponent(db, owner, page.id, button, "down");
    const moved = (await editablePage(db, owner, page.id)).draft.components;
    expect(moved.map((c) => [c.type, c.slot])).toEqual([
      ["columns", undefined],
      ["rich-text", 1],
      ["button", 1],
    ]);
  });
});

describe("the Site frame", () => {
  it("is made once per Site, starting with a header, the Page content and a footer", async () => {
    const { owner, site } = await givenPage();
    const frame = await openSiteFrame(db, owner, site.id);
    expect((await openSiteFrame(db, owner, site.id)).id).toBe(frame.id);

    const editable = await editablePage(db, owner, frame.id);
    expect(editable.isFrame).toBe(true);
    expect(editable.draft.components.map((c) => c.type)).toEqual(["header", "page-content", "footer"]);
    expect((await listSitePages(db, owner, site.id)).items.filter((p) => p.isFrame).map((p) => p.id)).toEqual([frame.id]);
    expect(await loadPublishedFrame(db, site.id)).toBeNull();

    await publishPage(db, owner, frame.id);
    expect((await loadPublishedFrame(db, site.id))?.components.map((c) => c.type)).toEqual(["header", "page-content", "footer"]);
    // Never served at its own address.
    expect(await loadPublishedPage(db, site.id, "/_frame")).toBeNull();
  });

  it("takes Site chrome once each, and only on the frame", async () => {
    const { owner, site, page } = await givenPage();
    const frame = await openSiteFrame(db, owner, site.id);
    const section = await addComponent(db, owner, frame.id, "section");

    await addComponent(db, owner, frame.id, "announcement-bar");
    await expect(addComponent(db, owner, frame.id, "announcement-bar")).rejects.toMatchObject({ code: "component-once" });
    await expect(addComponent(db, owner, frame.id, "header")).rejects.toMatchObject({ code: "component-once" });
    await expect(addComponent(db, owner, page.id, "announcement-bar")).rejects.toMatchObject({ code: "component-frame-only" });
    await expect(addComponent(db, owner, page.id, "footer")).rejects.toMatchObject({ code: "component-frame-only" });
    await expect(addComponent(db, owner, frame.id, "page-content")).rejects.toMatchObject({ code: "component-fixed" });
    const content = (await editablePage(db, owner, frame.id)).draft.components.find((c) => c.type === "page-content")!;
    await expect(addComponent(db, owner, frame.id, "rich-text", { into: { parent: content.id, slot: 0 } })).rejects.toMatchObject({
      code: "component-not-a-layout",
    });
    await expect(removeComponent(db, owner, frame.id, content.id)).rejects.toMatchObject({ code: "component-fixed" });
    // General Components may go in the frame, such as social icons in a section above the footer.
    await addComponent(db, owner, frame.id, "social-icons", { into: { parent: section, slot: 0 } });
  });

  it("has no address or search settings, and starts again when its changes are discarded before publishing", async () => {
    const { owner, site } = await givenPage();
    const frame = await openSiteFrame(db, owner, site.id);
    await expect(updatePageSettings(db, owner, frame.id, { title: "X", slug: "x", seoTitle: "", seoDescription: "" })).rejects.toMatchObject({
      code: "frame-has-no-settings",
    });
    await addComponent(db, owner, frame.id, "announcement-bar");
    await discardDraft(db, owner, frame.id);
    expect(await types(owner, frame.id)).toEqual(["header", "page-content", "footer"]);
  });
});
