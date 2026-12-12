import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenPhoto, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { eq } from "drizzle-orm";
import { pages } from "../db/schema";
import { createSite } from "../admin/artists";
import { setStaffRoles } from "../admin/staff";
import { defineComponent } from "../components/definition";
import { ComponentRegistry, componentRegistry } from "../components/registry";
import { loadPublishedPage } from "../sites/load-page";
import {
  addComponent,
  createPage,
  createPreviewLink,
  discardDraft,
  editablePage,
  listSitePages,
  loadPreviewByToken,
  loadPreviewPage,
  moveComponent,
  pagesNeedingAttention,
  PREVIEW_LINK_LIFETIME_MS,
  publishPage,
  removeComponent,
  updateComponent,
  updatePageSettings,
} from "./page-builder";

const db = useTestDb({ beforeEach, afterAll });

function form(values: Record<string, string>) {
  const f = new FormData();
  for (const [k, v] of Object.entries(values)) f.set(k, v);
  return f;
}

async function givenSiteWithTeam() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
  const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" });

  const other = await givenWorkspace(db, { slug: "other-mgmt" });
  const otherOwner = await givenStaff(db, { workspaceId: other.id, email: "o@y.test", isOwner: true });

  return { owner, designer, editor, site, artist, otherOwner };
}

async function givenDraftPage() {
  const team = await givenSiteWithTeam();
  const created = await createPage(db, team.designer, team.site.id, { title: "Tour", slug: "tour" });
  return { ...team, page: { ...created, site: team.site } };
}

describe("creating Pages", () => {
  it("lets a Designer create a Page that stays a Draft, invisible on the live Site", async () => {
    const { designer, site } = await givenSiteWithTeam();

    const page = await createPage(db, designer, site.id, { title: "Tour dates", slug: "Tour" });

    expect(await loadPublishedPage(db, site.id, "/tour")).toBeNull();
    const pages = (await listSitePages(db, designer, site.id)).items;
    expect(pages.map((p) => [p.path, p.title, p.status])).toEqual([
      ["/", "Main", "published"],
      ["/tour", "Tour dates", "unpublished"],
    ]);
    expect(pages[1].id).toBe(page.id);
  });

  it("accepts nested slugs like news/archive", async () => {
    const { designer, site } = await givenSiteWithTeam();

    await createPage(db, designer, site.id, { title: "Archive", slug: "/news/archive/" });

    expect((await listSitePages(db, designer, site.id)).items.map((p) => p.path)).toContain("/news/archive");
  });

  it.each(["", "a b", "tour!", "-tour", "tour--", "news//archive", "x".repeat(201)])("refuses the slug %j", async (slug) => {
    const { designer, site } = await givenSiteWithTeam();

    await expect(createPage(db, designer, site.id, { title: "T", slug })).rejects.toMatchObject({ code: "path-invalid" });
  });

  it("refuses a path another Page of the Site already has, live or in a Draft", async () => {
    const { designer, site } = await givenDraftPage();

    await expect(createPage(db, designer, site.id, { title: "Again", slug: "tour" })).rejects.toMatchObject({
      code: "path-taken",
    });
  });

  it("needs a title", async () => {
    const { designer, site } = await givenSiteWithTeam();

    await expect(createPage(db, designer, site.id, { title: " ", slug: "tour" })).rejects.toMatchObject({
      code: "title-missing",
    });
  });
});

describe("who may build Pages", () => {
  it("refuses an Editor, whose role covers Content only", async () => {
    const { editor, site } = await givenSiteWithTeam();

    await expect(createPage(db, editor, site.id, { title: "T", slug: "t" })).rejects.toMatchObject({
      code: "not-permitted",
    });
    await expect(listSitePages(db, editor, site.id)).rejects.toMatchObject({ code: "not-permitted" });
  });

  it("lets a Workspace owner build Pages", async () => {
    const { owner, site } = await givenSiteWithTeam();

    await expect(createPage(db, owner, site.id, { title: "T", slug: "t" })).resolves.toBeDefined();
  });

  it("treats another Workspace's Site and Pages as not found", async () => {
    const { otherOwner, site, page } = await givenDraftPage();

    await expect(createPage(db, otherOwner, site.id, { title: "T", slug: "t" })).rejects.toMatchObject({
      code: "site-not-found",
    });
    await expect(editablePage(db, otherOwner, page.id)).rejects.toMatchObject({ code: "page-not-found" });
    await expect(publishPage(db, otherOwner, page.id)).rejects.toMatchObject({ code: "page-not-found" });
    await expect(editablePage(db, otherOwner, "not-a-uuid")).rejects.toMatchObject({ code: "page-not-found" });
  });

  it("refuses an Editor on every Page action", async () => {
    const { editor, page } = await givenDraftPage();

    for (const attempt of [
      () => updatePageSettings(db, editor, page.id, { title: "x", slug: "x", seoTitle: "", seoDescription: "" }),
      () => addComponent(db, editor, page.id, "rich-text"),
      () => publishPage(db, editor, page.id),
      () => discardDraft(db, editor, page.id),
    ]) {
      await expect(attempt()).rejects.toMatchObject({ code: "not-permitted" });
    }
  });
});

describe("building a Page from Components", () => {
  it("adds a Component with its default settings at the end", async () => {
    const { designer, page } = await givenDraftPage();

    await addComponent(db, designer, page.id, "rich-text");
    await addComponent(db, designer, page.id, "rich-text");

    const editing = await editablePage(db, designer, page.id);
    expect(editing.draft.components).toHaveLength(2);
    expect(editing.draft.components[0]).toMatchObject({ type: "rich-text", props: componentRegistry.get("rich-text")!.defaults });
    expect(editing.draft.components[0].id).not.toBe(editing.draft.components[1].id);
  });

  it("refuses a Component type that is not in the library", async () => {
    const { designer, page } = await givenDraftPage();

    await expect(addComponent(db, designer, page.id, "no-such")).rejects.toMatchObject({ code: "component-type-unknown" });
  });

  it("refuses a rich text link to an address Sites refuse, naming the setting", async () => {
    const { designer, page } = await givenDraftPage();
    await addComponent(db, designer, page.id, "rich-text");
    const [placed] = (await editablePage(db, designer, page.id)).draft.components;
    await expect(updateComponent(db, designer, page.id, placed.id, form({ blocks: "[Go](javascript:alert)" }))).rejects.toMatchObject({
      code: "rich-text-link-invalid",
      field: "blocks",
    });
    await updateComponent(db, designer, page.id, placed.id, form({ blocks: "See [the tour](/tour)." }));
  });

  it("saves a Component's settings after validating them against its schema", async () => {
    const { designer, page } = await givenDraftPage();
    await addComponent(db, designer, page.id, "rich-text");
    const [placed] = (await editablePage(db, designer, page.id)).draft.components;

    await updateComponent(db, designer, page.id, placed.id, form({ blocks: "# Tour\n\nSee you there." }));

    const [saved] = (await editablePage(db, designer, page.id)).draft.components;
    expect(saved.props).toEqual({
      blocks: [
        { type: "heading", level: 1, text: "Tour" },
        { type: "paragraph", text: "See you there." },
      ],
      width: "text",
    });
  });

  it("refuses invalid settings and keeps the old ones", async () => {
    const team = await givenSiteWithTeam();
    const registry = new ComponentRegistry([
      defineComponent({
        type: "counter",
        name: "Counter",
        description: "test",
        schema: z.object({ count: z.number().int().min(0) }),
        defaults: { count: 1 },
        fields: [{ name: "count", label: "Count", kind: "number" }],
        classNames: [],
        render: () => null,
      }),
    ]);
    const page = await createPage(db, team.designer, team.site.id, { title: "T", slug: "t" });
    await addComponent(db, team.designer, page.id, "counter", { registry });
    const [placed] = (await editablePage(db, team.designer, page.id)).draft.components;

    await expect(
      updateComponent(db, team.designer, page.id, placed.id, form({ count: "-3" }), { registry }),
    ).rejects.toMatchObject({ code: "settings-invalid", field: "count" });
    expect((await editablePage(db, team.designer, page.id)).draft.components[0].props).toEqual({ count: 1 });
  });

  it("takes a new Component type with no change to the Page builder", async () => {
    const team = await givenSiteWithTeam();
    const registry = new ComponentRegistry([
      ...componentRegistry.all(),
      defineComponent({
        type: "test-banner",
        name: "Banner",
        description: "test",
        schema: z.object({ text: z.string().min(1) }),
        defaults: { text: "Hello" },
        fields: [{ name: "text", label: "Text", kind: "text" }],
        classNames: [],
        render: () => null,
      }),
    ]);
    const page = await createPage(db, team.designer, team.site.id, { title: "T", slug: "t" });

    await addComponent(db, team.designer, page.id, "test-banner", { registry });
    const [placed] = (await editablePage(db, team.designer, page.id)).draft.components;
    await updateComponent(db, team.designer, page.id, placed.id, form({ text: "Out now" }), { registry });
    await publishPage(db, team.designer, page.id);

    expect((await loadPublishedPage(db, team.site.id, "/t"))?.components).toEqual([
      { id: placed.id, type: "test-banner", props: { text: "Out now" }, parent: null, slot: 0 },
    ]);
    // Published again, each Component keeps its id, so forms visitors have open still name it.
    await updateComponent(db, team.designer, page.id, placed.id, form({ text: "On tour" }), { registry });
    await publishPage(db, team.designer, page.id);
    expect((await loadPublishedPage(db, team.site.id, "/t"))?.components.map((c) => c.id)).toEqual([placed.id]);
  });

  it("moves Components up and down and removes them", async () => {
    const { designer, page } = await givenDraftPage();
    for (const text of ["one", "two", "three"]) {
      await addComponent(db, designer, page.id, "rich-text");
      const components = (await editablePage(db, designer, page.id)).draft.components;
      await updateComponent(db, designer, page.id, components.at(-1)!.id, form({ blocks: text }));
    }
    const texts = async () =>
      (await editablePage(db, designer, page.id)).draft.components.map(
        (c) => (c.props.blocks as { text: string }[])[0].text,
      );
    const idOf = async (text: string) =>
      (await editablePage(db, designer, page.id)).draft.components.find(
        (c) => (c.props.blocks as { text: string }[])[0].text === text,
      )!.id;

    await moveComponent(db, designer, page.id, await idOf("three"), "up");
    expect(await texts()).toEqual(["one", "three", "two"]);
    await moveComponent(db, designer, page.id, await idOf("one"), "up"); // already first: no change
    await moveComponent(db, designer, page.id, await idOf("one"), "down");
    expect(await texts()).toEqual(["three", "one", "two"]);
    // Dragged to a place, counted from 0.
    await moveComponent(db, designer, page.id, await idOf("two"), 0);
    expect(await texts()).toEqual(["two", "three", "one"]);
    await moveComponent(db, designer, page.id, await idOf("two"), 2);
    expect(await texts()).toEqual(["three", "one", "two"]);
    await moveComponent(db, designer, page.id, await idOf("two"), 7); // no such place: no change
    expect(await texts()).toEqual(["three", "one", "two"]);
    await removeComponent(db, designer, page.id, await idOf("one"));
    expect(await texts()).toEqual(["three", "two"]);
    await expect(removeComponent(db, designer, page.id, "nope")).rejects.toMatchObject({ code: "component-not-found" });
  });
});

describe("Drafts, preview and publishing", () => {
  it("keeps changes to a live Page in a Draft until it is published", async () => {
    const { designer, site } = await givenSiteWithTeam();
    const [home] = (await listSitePages(db, designer, site.id)).items;
    await addComponent(db, designer, home.id, "rich-text");
    await updatePageSettings(db, designer, home.id, {
      title: "Welcome",
      slug: "",
      seoTitle: "The Undertones: official site",
      seoDescription: "Derry's finest.",
    });

    expect(await loadPublishedPage(db, site.id, "/")).toMatchObject({ title: "Main", components: [] });
    expect((await listSitePages(db, designer, site.id)).items[0].status).toBe("changed");
    expect(await loadPreviewPage(db, designer, home.id)).toMatchObject({
      title: "Welcome",
      seoTitle: "The Undertones: official site",
      components: [{ type: "rich-text" }],
    });

    await publishPage(db, designer, home.id);

    expect(await loadPublishedPage(db, site.id, "/")).toMatchObject({
      title: "Welcome",
      seoTitle: "The Undertones: official site",
      seoDescription: "Derry's finest.",
      components: [{ type: "rich-text" }],
    });
    const after = await editablePage(db, designer, home.id);
    expect(after.hasDraft).toBe(false);
    expect((await listSitePages(db, designer, site.id)).items[0].status).toBe("published");
  });

  it("keeps a Page out of search engines when its Designer asks, from when it is published", async () => {
    const { designer, site } = await givenSiteWithTeam();
    const page = await createPage(db, designer, site.id, { title: "Press kit", slug: "press-kit" });
    await publishPage(db, designer, page.id);
    expect(await loadPublishedPage(db, site.id, "/press-kit")).toMatchObject({ hideFromSearch: false });

    await updatePageSettings(db, designer, page.id, { title: "Press kit", slug: "press-kit", seoTitle: "", seoDescription: "", hideFromSearch: true });
    expect(await loadPreviewPage(db, designer, page.id)).toMatchObject({ hideFromSearch: true });
    expect(await loadPublishedPage(db, site.id, "/press-kit")).toMatchObject({ hideFromSearch: false });

    await publishPage(db, designer, page.id);
    expect(await loadPublishedPage(db, site.id, "/press-kit")).toMatchObject({ hideFromSearch: true });
    // A later change keeps it hidden.
    await addComponent(db, designer, page.id, "rich-text");
    expect(await loadPreviewPage(db, designer, page.id)).toMatchObject({ hideFromSearch: true });
  });

  it("refuses every problem with a new Page at once", async () => {
    const { designer, site } = await givenSiteWithTeam();
    await expect(createPage(db, designer, site.id, { title: " ", slug: "Not OK!" })).rejects.toMatchObject({
      problems: [
        { field: "title", code: "title-missing" },
        { field: "slug", code: "path-invalid" },
      ],
    });
  });

  it("refuses every problem in Page settings at once", async () => {
    const { designer, page } = await givenDraftPage();
    await expect(
      updatePageSettings(db, designer, page.id, { title: " ", slug: "Not OK!", seoTitle: "x".repeat(61), seoDescription: "x".repeat(161) }),
    ).rejects.toMatchObject({
      problems: [
        { field: "title", code: "title-missing" },
        { field: "slug", code: "path-invalid" },
        { field: "seoTitle", code: "seo-title-too-long" },
        { field: "seoDescription", code: "seo-description-too-long" },
      ],
    });
  });

  it("keeps the home Page at /", async () => {
    const { designer, site } = await givenSiteWithTeam();
    const [home] = (await listSitePages(db, designer, site.id)).items;

    await expect(
      updatePageSettings(db, designer, home.id, { title: "Home", slug: "home", seoTitle: "", seoDescription: "" }),
    ).rejects.toMatchObject({ code: "home-path-fixed" });
  });

  it("moves a published Page to its new address on publish, not before", async () => {
    const { designer, site, page } = await givenDraftPage();
    await publishPage(db, designer, page.id);

    await updatePageSettings(db, designer, page.id, { title: "Tour", slug: "live", seoTitle: "", seoDescription: "" });
    expect(await loadPublishedPage(db, site.id, "/tour")).not.toBeNull();
    expect(await loadPublishedPage(db, site.id, "/live")).toBeNull();

    await publishPage(db, designer, page.id);
    expect(await loadPublishedPage(db, site.id, "/tour")).toBeNull();
    expect(await loadPublishedPage(db, site.id, "/live")).not.toBeNull();
  });

  it("discards a Draft, going back to the live Page", async () => {
    const { designer, site, page } = await givenDraftPage();
    await publishPage(db, designer, page.id);
    await addComponent(db, designer, page.id, "rich-text");

    await discardDraft(db, designer, page.id);

    expect((await editablePage(db, designer, page.id)).draft.components).toEqual([]);
    expect((await listSitePages(db, designer, site.id)).items.find((p) => p.id === page.id)?.status).toBe("published");
  });

  it("frees the old address when a never-published Page is given a new one", async () => {
    const { designer, site, page } = await givenDraftPage();
    await updatePageSettings(db, designer, page.id, { title: "Gigs", slug: "gigs", seoTitle: "", seoDescription: "" });

    await expect(createPage(db, designer, site.id, { title: "Tour", slug: "tour" })).resolves.toBeDefined();
  });

  it("refuses, rather than fails, when two Pages race for the same address", async () => {
    const { designer, site } = await givenSiteWithTeam();

    const results = await Promise.allSettled([
      createPage(db, designer, site.id, { title: "Gigs", slug: "gigs" }),
      createPage(db, designer, site.id, { title: "Shows", slug: "gigs" }),
    ]);

    expect(results.filter((r) => r.status === "fulfilled")).toHaveLength(1);
    const refused = results.find((r) => r.status === "rejected") as PromiseRejectedResult;
    expect(refused.reason).toMatchObject({ code: "path-taken", field: "slug" });
  });

  it("has nothing to publish when there is no Draft", async () => {
    const { designer, page } = await givenDraftPage();
    await publishPage(db, designer, page.id);

    await expect(publishPage(db, designer, page.id)).rejects.toMatchObject({ code: "nothing-to-publish" });
  });

  it("does not publish a Draft whose new address was taken by another Page meanwhile", async () => {
    const { designer, site, page } = await givenDraftPage();
    await publishPage(db, designer, page.id);
    await updatePageSettings(db, designer, page.id, { title: "Tour", slug: "gigs", seoTitle: "", seoDescription: "" });

    await expect(createPage(db, designer, site.id, { title: "Gigs", slug: "gigs" })).rejects.toMatchObject({
      code: "path-taken",
    });
  });
});

describe("publish rules (#121)", () => {
  it("publish only once every image on the Page is described and tagged, saying everything at once", async () => {
    const { designer, page, artist } = await givenDraftPage();
    await addComponent(db, designer, page.id, "image");
    await addComponent(db, designer, page.id, "image");
    const [first, second] = (await editablePage(db, designer, page.id)).draft.components;
    const undescribed = await givenPhoto(db, artist.id, { altText: null });
    const untagged = await givenPhoto(db, artist.id, { tagged: false });
    await updateComponent(db, designer, page.id, first.id, form({ image: undescribed.id, caption: "", width: "wide" }));
    await updateComponent(db, designer, page.id, second.id, form({ image: untagged.id, caption: "", width: "wide" }));

    await expect(publishPage(db, designer, page.id)).rejects.toMatchObject({
      problems: [
        { field: "", code: "image-needs-alt" },
        { field: "", code: "media-needs-tag" },
      ],
    });
    await updateComponent(db, designer, page.id, first.id, form({ image: (await givenPhoto(db, artist.id)).id, caption: "", width: "wide" }));
    await updateComponent(db, designer, page.id, second.id, form({ image: (await givenPhoto(db, artist.id)).id, caption: "", width: "wide" }));
    await publishPage(db, designer, page.id);
  });

  it("show live Pages that break the rules as Needs attention, leaving them live", async () => {
    const { designer, page, site } = await givenDraftPage();
    const other = await createPage(db, designer, site.id, { title: "News", slug: "news" });
    await publishPage(db, designer, page.id);
    await publishPage(db, designer, other.id);
    // Moved across from an old site, before the limits.
    await db.update(pages).set({ title: "x".repeat(121), seoTitle: "x".repeat(61), seoDescription: "x".repeat(161) }).where(eq(pages.id, page.id));

    const attention = await pagesNeedingAttention(db, designer, site.id, [page.id, other.id]);
    expect(attention.get(page.id)).toEqual([
      { field: "title", code: "title-too-long" },
      { field: "seoTitle", code: "seo-title-too-long" },
      { field: "seoDescription", code: "seo-description-too-long" },
    ]);
    expect(attention.has(other.id)).toBe(false);
    // The Pages list's status filter finds them.
    expect((await listSitePages(db, designer, site.id, { only: "pages", filter: { status: "attention" } })).items.map((p) => p.id)).toEqual([page.id]);
    expect((await loadPublishedPage(db, site.id, "/tour"))?.title).toBe("x".repeat(121));
  });
});

describe("private preview links", () => {
  it("show the Draft on the Site to anyone with the link, until it expires", async () => {
    const { designer, site, page } = await givenDraftPage();
    await addComponent(db, designer, page.id, "rich-text");
    const now = new Date("2027-01-01T12:00:00Z");

    const token = await createPreviewLink(db, designer, page.id, { now });

    const preview = await loadPreviewByToken(db, site.id, token, { now });
    expect(preview).toMatchObject({ pageId: page.id, page: { title: "Tour", components: [{ type: "rich-text" }] } });
    const later = new Date(now.getTime() + PREVIEW_LINK_LIFETIME_MS + 1000);
    expect(await loadPreviewByToken(db, site.id, token, { now: later })).toEqual({ refused: "expired" });
  });

  it("stop working once the Page is published or its changes are discarded", async () => {
    const { designer, site, page } = await givenDraftPage();
    const beforePublish = await createPreviewLink(db, designer, page.id);
    await publishPage(db, designer, page.id);
    expect(await loadPreviewByToken(db, site.id, beforePublish)).toEqual({ refused: "unknown" });

    await addComponent(db, designer, page.id, "rich-text");
    const beforeDiscard = await createPreviewLink(db, designer, page.id);
    await discardDraft(db, designer, page.id);
    expect(await loadPreviewByToken(db, site.id, beforeDiscard)).toEqual({ refused: "unknown" });
  });

  it("only work on the Page's own Site, and not with a made-up token", async () => {
    const { designer, page } = await givenDraftPage();
    const token = await createPreviewLink(db, designer, page.id);
    const workspace = await givenWorkspace(db);
    const artist = await givenArtist(db, { workspaceId: workspace.id, name: "Ash" });
    const otherSite = await createSite(db, workspace.id, artist.id, { name: "Ash", subdomain: "ash" });

    expect(await loadPreviewByToken(db, otherSite.id, token)).toEqual({ refused: "other-site" });
    expect(await loadPreviewByToken(db, page.site.id, "made-up")).toEqual({ refused: "unknown" });
  });

  it("can only be made by someone who may design the Page", async () => {
    const { editor, page } = await givenDraftPage();

    await expect(createPreviewLink(db, editor, page.id)).rejects.toMatchObject({ code: "not-permitted" });
  });
});
