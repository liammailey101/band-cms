import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenPhoto, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createNewsPost } from "../content/news";
import { componentInstances, lineupMembers, media, newsPosts, pages, sites } from "../db/schema";
import { setStaffRoles } from "../admin/staff";
import { listMedia, mediaWithUsage } from "./media";

const db = useTestDb({ beforeEach, afterAll });

async function givenEditor() {
  const workspace = await givenWorkspace(db);
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor" });
  const [site] = await db.insert(sites).values({ artistId: artist.id, name: "Site", subdomain: `usage-${artist.id.slice(0, 8)}` }).returning();
  const [page] = await db.insert(pages).values({ siteId: site.id, path: "/", title: "Home" }).returning();
  return { editor, artist, page };
}

const unusedIds = async (editor: Parameters<typeof listMedia>[1], artistId: string) =>
  (await listMedia(db, editor, artistId, { filter: { used: "no" } })).items.map((item) => item.id);

describe("which items use a media item (#154)", () => {
  it("follows a Content item's Draft as it changes and when it is deleted", async () => {
    const { editor, artist } = await givenEditor();
    const photo = await givenPhoto(db, artist.id);
    const post = await createNewsPost(db, editor, artist.id, { title: "Tour" });
    expect(await unusedIds(editor, artist.id)).toEqual([photo.id]);

    await db.update(newsPosts).set({ draft: { body: `![The band](${photo.id})` } as never }).where(eq(newsPosts.id, post.id));
    expect((await mediaWithUsage(db, editor, artist.id, photo.id)).content).toEqual([{ type: "news", id: post.id, title: "Tour" }]);
    expect(await unusedIds(editor, artist.id)).toEqual([]);

    await db.delete(newsPosts).where(eq(newsPosts.id, post.id));
    expect((await mediaWithUsage(db, editor, artist.id, photo.id)).content).toEqual([]);
    expect(await unusedIds(editor, artist.id)).toEqual([photo.id]);
  });

  it("counts a Page as using a photo while any of its Components names it", async () => {
    const { editor, artist, page } = await givenEditor();
    const photo = await givenPhoto(db, artist.id);
    const [hero] = await db.insert(componentInstances).values({ pageId: page.id, position: 0, type: "image", props: { image: photo.id } }).returning();
    await db.insert(componentInstances).values({ pageId: page.id, position: 1, type: "image", props: { image: photo.id } });
    expect((await mediaWithUsage(db, editor, artist.id, photo.id)).usage).toEqual([{ pageId: page.id, title: "Home", path: "/", siteName: "Site" }]);

    await db.delete(componentInstances).where(eq(componentInstances.id, hero.id));
    expect(await unusedIds(editor, artist.id)).toEqual([]);

    await db.delete(componentInstances).where(eq(componentInstances.pageId, page.id));
    expect(await unusedIds(editor, artist.id)).toEqual([photo.id]);
    expect((await mediaWithUsage(db, editor, artist.id, photo.id)).usage).toEqual([]);
  });

  it("ignores another Artist's media named in an item", async () => {
    const { editor, artist } = await givenEditor();
    const other = await givenEditor();
    const theirs = await givenPhoto(db, other.artist.id);
    const post = await createNewsPost(db, editor, artist.id, { title: "Tour" });
    await db.update(newsPosts).set({ coverImage: theirs.id }).where(eq(newsPosts.id, post.id));
    expect(await unusedIds(other.editor, other.artist.id)).toEqual([theirs.id]);
  });

  it("finds an item that named a media item before the media item was added", async () => {
    const { editor, artist } = await givenEditor();
    const id = "0b0e5c3c-7d1f-4d6e-9a59-3f1b2a6c9e10";
    const post = await createNewsPost(db, editor, artist.id, { title: "Tour" });
    await db.update(newsPosts).set({ draft: { body: `![The band](${id.toUpperCase()})` } as never }).where(eq(newsPosts.id, post.id));
    const [photo] = await db.insert(media).values({ id, artistId: artist.id, kind: "image", title: "Late", filename: "late.png", contentType: "image/png", size: 1, altText: "Late", variants: [320] }).returning();

    expect((await mediaWithUsage(db, editor, artist.id, photo.id)).content).toEqual([{ type: "news", id: post.id, title: "Tour" }]);
  });

  it("counts only the places a media item can be used, as before", async () => {
    const { editor, artist } = await givenEditor();
    const photo = await givenPhoto(db, artist.id);
    await db.insert(lineupMembers).values({ artistId: artist.id, name: "Feargal", role: "Vocals", bio: `see ${photo.id}`, position: 0 });
    expect(await unusedIds(editor, artist.id)).toEqual([photo.id]);
  });
});
