import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace, givenPhoto } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import { newsPosts } from "../db/schema";
import { updateMedia, uploadMedia } from "../media/media";
import { diskStorage } from "../media/storage";
import {
  createNewsPost,
  deleteNewsPost,
  discardNewsDraft,
  editableNewsPost,
  listNewsPosts,
  newsNeedingAttention,
  publishNewsPost,
  saveNewsDraft,
  slugFromTitle,
  tagsFromText,
  unpublishNewsPost,
  type NewsDraftInput,
} from "./news";
import { submitForApproval } from "./approvals";
import { liveNews, liveNewsPost } from "./news-public";

const db = useTestDb({ beforeEach, afterAll });

async function givenTeam() {
  const workspace = await givenWorkspace(db);
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const otherArtist = await givenArtist(db, { workspaceId: workspace.id, name: "Ash" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor", [otherArtist.id]: "editor" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  // Posts need a described, tagged cover photo to be published (#121).
  cover = (await givenPhoto(db, artist.id)).id;
  return { editor, designer, artist, otherArtist };
}

let cover = "";

const form = (input: Partial<NewsDraftInput> = {}): NewsDraftInput => ({
  title: "New album announced",
  slug: "",
  summary: "Our first album in years.",
  body: "# Dig Yourself Deep\n\nOut in May.",
  coverImage: cover,
  tags: "Releases, Tour",
  author: "",
  ...input,
});

const now = new Date("2026-12-10T12:00:00Z");

describe("News posts", () => {
  it("are written by Editors as Drafts that no Site shows until published", async () => {
    const { editor, artist } = await givenTeam();
    const post = await createNewsPost(db, editor, artist.id, { title: "New album announced" });
    await saveNewsDraft(db, editor, artist.id, post.id, form());

    const editable = await editableNewsPost(db, editor, artist.id, post.id, { now });
    expect(editable.status).toBe("draft");
    expect(editable.draft).toMatchObject({
      slug: "new-album-announced",
      tags: ["releases", "tour"],
      body: [
        { type: "heading", level: 1, text: "Dig Yourself Deep" },
        { type: "paragraph", text: "Out in May." },
      ],
    });
    expect((await liveNews(db, artist.id, { now, limit: 10 })).total).toBe(0);

    await publishNewsPost(db, editor, artist.id, post.id, { now });
    const live = await liveNewsPost(db, artist.id, { slug: "new-album-announced" }, now);
    expect(live).toMatchObject({ title: "New album announced", summary: "Our first album in years.", publishedAt: now });
    expect((await listNewsPosts(db, editor, artist.id, { now })).items).toEqual([
      expect.objectContaining({ id: post.id, title: "New album announced", status: "published" }),
    ]);
  });

  it("list by title, tag and status, including scheduled and waiting for approval", async () => {
    const { editor, artist } = await givenTeam();
    const live = await createNewsPost(db, editor, artist.id, { title: "Tour announced" });
    await saveNewsDraft(db, editor, artist.id, live.id, form({ title: "Tour announced", tags: "Tour" }));
    await publishNewsPost(db, editor, artist.id, live.id, { now });
    const later = await createNewsPost(db, editor, artist.id, { title: "Album out" });
    await saveNewsDraft(db, editor, artist.id, later.id, form({ title: "Album out", tags: "Releases" }));
    await publishNewsPost(db, editor, artist.id, later.id, { now, goLiveAt: new Date("2027-01-01T09:00:00Z") });
    await saveNewsDraft(db, editor, artist.id, later.id, form({ title: "Album out", tags: "Releases", summary: "Changed before it goes live." }));
    const waiting = await createNewsPost(db, editor, artist.id, { title: "Fan club news" });
    await submitForApproval(db, editor, artist.id, "news", waiting.id);
    const titles = async (filter: Record<string, string>) => (await listNewsPosts(db, editor, artist.id, { filter, now })).items.map((p) => p.title);

    expect(await titles({ q: "TOUR" })).toEqual(["Tour announced"]);
    expect(await titles({ tag: "releases" })).toEqual(["Album out"]);
    expect(await titles({ status: "scheduled" })).toEqual(["Album out"]);
    // A scheduled post isn't live yet, so it never "needs attention" (#121), even lacking a cover.
    await db.update(newsPosts).set({ coverImage: null }).where(eq(newsPosts.id, later.id));
    expect((await newsNeedingAttention.among(db, artist.id)).has(later.id)).toBe(false);
    expect(await titles({ status: "live" })).toEqual(["Tour announced"]);
    // A scheduled post with changes is still Scheduled, not Unpublished changes.
    expect(await titles({ status: "changed" })).toEqual([]);
    expect(await titles({ status: "draft" })).toEqual(["Fan club news"]);
    expect(await titles({ status: "waiting" })).toEqual(["Fan club news"]);
    expect(await titles({ sort: "title" })).toEqual(["Album out", "Fan club news", "Tour announced"]);
  });

  it("list a page at a time, newest first, counted in the database", async () => {
    const { editor, artist } = await givenTeam();
    for (const title of ["One", "Two", "Three", "Four", "Five"]) await createNewsPost(db, editor, artist.id, { title });
    const second = await listNewsPosts(db, editor, artist.id, { page: { page: 2, size: 2 } });
    expect(second).toMatchObject({ total: 5, page: 2, pageCount: 3, first: 3, last: 4 });
    expect(second.items.map((post) => post.title)).toEqual(["Three", "Two"]);
    const pastTheEnd = await listNewsPosts(db, editor, artist.id, { page: { page: 9, size: 2 } });
    expect(pastTheEnd).toMatchObject({ page: 3 });
    expect(pastTheEnd.items.map((post) => post.title)).toEqual(["One"]);
  });

  it("keep live as they are while changes wait in the Draft, which can be discarded", async () => {
    const { editor, artist } = await givenTeam();
    const post = await createNewsPost(db, editor, artist.id, { title: "Tour dates" });
    await saveNewsDraft(db, editor, artist.id, post.id, form({ title: "Tour dates" }));
    await publishNewsPost(db, editor, artist.id, post.id, { now });

    await saveNewsDraft(db, editor, artist.id, post.id, form({ title: "Tour dates (updated)", slug: "tour-dates" }));
    expect((await liveNewsPost(db, artist.id, { slug: "tour-dates" }, now))?.title).toBe("Tour dates");
    expect((await editableNewsPost(db, editor, artist.id, post.id, { now })).status).toBe("changed");

    await discardNewsDraft(db, editor, artist.id, post.id);
    expect((await editableNewsPost(db, editor, artist.id, post.id, { now })).draft.title).toBe("Tour dates");
    await expect(publishNewsPost(db, editor, artist.id, post.id, { now })).rejects.toMatchObject({ code: "nothing-to-publish" });
  });

  it("name an optional author, live once published; a Draft saved before authors existed keeps the live one", async () => {
    const { editor, artist } = await givenTeam();
    const post = await createNewsPost(db, editor, artist.id, { title: "Live review" });
    await saveNewsDraft(db, editor, artist.id, post.id, form({ title: "Live review", slug: "live-review", author: "  Jane Doe " }));
    await publishNewsPost(db, editor, artist.id, post.id, { now });
    expect((await liveNewsPost(db, artist.id, { slug: "live-review" }, now))?.author).toBe("Jane Doe");

    await db.update(newsPosts).set({ draft: { slug: "live-review", title: "Live review!", summary: "", body: [{ type: "paragraph", text: "Loud." }], coverImage: cover, tags: [] } }).where(eq(newsPosts.id, post.id));
    await publishNewsPost(db, editor, artist.id, post.id, { now });
    expect(await liveNewsPost(db, artist.id, { slug: "live-review" }, now)).toMatchObject({ title: "Live review!", author: "Jane Doe" });

    await expect(saveNewsDraft(db, editor, artist.id, post.id, form({ author: "x".repeat(201) }))).rejects.toMatchObject({ code: "author-too-long", field: "author" });
  });

  it("can be scheduled, appearing only once their time comes, or back-dated", async () => {
    const { editor, artist } = await givenTeam();
    const later = await createNewsPost(db, editor, artist.id, { title: "Coming soon" });
    const old = await createNewsPost(db, editor, artist.id, { title: "From the archive" });
    await saveNewsDraft(db, editor, artist.id, later.id, form({ title: "Coming soon" }));
    await saveNewsDraft(db, editor, artist.id, old.id, form({ title: "From the archive" }));
    const tomorrow = new Date(now.getTime() + 24 * 3600_000);
    const lastYear = new Date("2025-06-01T09:00:00Z");

    await publishNewsPost(db, editor, artist.id, later.id, { goLiveAt: tomorrow, now });
    await publishNewsPost(db, editor, artist.id, old.id, { goLiveAt: lastYear, now });

    expect((await editableNewsPost(db, editor, artist.id, later.id, { now })).status).toBe("scheduled");
    expect((await liveNews(db, artist.id, { now, limit: 10 })).posts.map((p) => p.title)).toEqual(["From the archive"]);
    expect((await liveNews(db, artist.id, { now: tomorrow, limit: 10 })).posts.map((p) => p.title)).toEqual(["Coming soon", "From the archive"]);
  });

  it("can be unpublished, keeping what they said as a Draft, and deleted", async () => {
    const { editor, artist } = await givenTeam();
    const post = await createNewsPost(db, editor, artist.id, { title: "Oops" });
    await saveNewsDraft(db, editor, artist.id, post.id, form({ title: "Oops" }));
    await publishNewsPost(db, editor, artist.id, post.id, { now });

    await unpublishNewsPost(db, editor, artist.id, post.id);
    expect(await liveNewsPost(db, artist.id, { slug: "oops" }, now)).toBeNull();
    expect(await editableNewsPost(db, editor, artist.id, post.id, { now })).toMatchObject({ status: "draft", hasDraft: true });

    await deleteNewsPost(db, editor, artist.id, post.id);
    expect((await listNewsPosts(db, editor, artist.id)).items).toEqual([]);
  });

  it("keep links in the body, refusing any to an address that is not a web page, email or page on the Site", async () => {
    const { editor, artist } = await givenTeam();
    const post = await createNewsPost(db, editor, artist.id, { title: "Tickets" });
    await saveNewsDraft(db, editor, artist.id, post.id, form({ body: "Buy [tickets](https://example.com/t) or [email us](mailto:a@b.co)." }));
    expect((await editableNewsPost(db, editor, artist.id, post.id, { now })).draft?.body).toEqual([
      { type: "paragraph", text: "Buy [tickets](https://example.com/t) or [email us](mailto:a@b.co)." },
    ]);
    await expect(saveNewsDraft(db, editor, artist.id, post.id, form({ body: "[Click](javascript:alert)" }))).rejects.toMatchObject({
      code: "rich-text-link-invalid",
      field: "body",
    });
  });

  it("give each post a URL name unique within the Artist", async () => {
    const { editor, artist, otherArtist } = await givenTeam();
    const first = await createNewsPost(db, editor, artist.id, { title: "Gig news" });
    const second = await createNewsPost(db, editor, artist.id, { title: "Gig news" });
    const elsewhere = await createNewsPost(db, editor, otherArtist.id, { title: "Gig news" });

    expect((await editableNewsPost(db, editor, artist.id, second.id)).draft.slug).toBe("gig-news-2");
    expect((await editableNewsPost(db, editor, otherArtist.id, elsewhere.id)).draft.slug).toBe("gig-news");
    await expect(saveNewsDraft(db, editor, artist.id, second.id, form({ slug: "gig-news" }))).rejects.toMatchObject({
      code: "slug-taken",
      field: "slug",
    });
    await expect(saveNewsDraft(db, editor, artist.id, first.id, form({ slug: "Not OK!" }))).rejects.toMatchObject({ code: "slug-invalid" });
  });

  it("are for Editors and owners of the Artist, not Designers or other Artists' Staff", async () => {
    const { editor, designer, artist, otherArtist } = await givenTeam();
    await expect(createNewsPost(db, designer, artist.id, { title: "No" })).rejects.toMatchObject({ code: "not-permitted" });
    const post = await createNewsPost(db, editor, otherArtist.id, { title: "Ash news" });
    // A post is only reachable through its own Artist.
    await expect(editableNewsPost(db, editor, artist.id, post.id)).rejects.toMatchObject({ code: "news-not-found" });
  });

  it("take a cover image from their own Artist's library, which must be described before publishing", async () => {
    const { editor, artist, otherArtist } = await givenTeam();
    const storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-news-")));
    const bytes = await sharp({ create: { width: 50, height: 50, channels: 3, background: "#224488" } }).png().toBuffer();
    const image = () => new File([new Uint8Array(bytes)], "cover.png", { type: "image/png" });
    const cover = await uploadMedia(db, editor, artist.id, image(), { storage, tags: { names: ["live"], createSimilar: true } });
    const foreign = await uploadMedia(db, editor, otherArtist.id, image(), { storage });
    const post = await createNewsPost(db, editor, artist.id, { title: "With a picture" });

    await expect(saveNewsDraft(db, editor, artist.id, post.id, form({ coverImage: foreign.id }))).rejects.toMatchObject({
      code: "media-not-found",
      field: "coverImage",
    });
    await saveNewsDraft(db, editor, artist.id, post.id, form({ coverImage: cover.id }));
    await expect(publishNewsPost(db, editor, artist.id, post.id, { now })).rejects.toMatchObject({ code: "image-needs-alt" });

    await updateMedia(db, editor, artist.id, cover.id, { title: "Cover", altText: "The band in a field", decorative: false });
    await publishNewsPost(db, editor, artist.id, post.id, { now });
    expect((await liveNewsPost(db, artist.id, { slug: "new-album-announced" }, now))?.coverImage).toBe(cover.id);
  });
});

describe("News helpers", () => {
  it("make URL names from titles", () => {
    expect(slugFromTitle("New album: 'Dig Yourself Deep'!")).toBe("new-album-dig-yourself-deep");
    expect(slugFromTitle("Café Brûlé")).toBe("cafe-brule");
    expect(slugFromTitle("!!!")).toBe("post");
  });

  it("tidy tags and refuse too many", () => {
    expect(tagsFromText(" Tour,  New   Music , tour,")).toEqual(["tour", "new music"]);
    expect(() => tagsFromText(Array.from({ length: 11 }, (_, i) => `t${i}`).join(","))).toThrow(
      expect.objectContaining({ code: "tags-invalid" }),
    );
  });
});
