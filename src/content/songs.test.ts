import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import { createSong, deleteSong, discardSongDraft, editableSong, listSongs, publishSong, saveSongDraft, unpublishSong, type SongDraftInput } from "./songs";
import { liveSong, liveSongs, songsForTitles } from "./songs-public";
import { currentSlugOf } from "./old-slugs";

const db = useTestDb({ beforeEach, afterAll });

async function givenTeam() {
  const workspace = await givenWorkspace(db);
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const otherArtist = await givenArtist(db, { workspaceId: workspace.id, name: "Other Band" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor", [otherArtist.id]: "editor" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  return { editor, designer, artist, otherArtist };
}

const form = (input: Partial<SongDraftInput> = {}): SongDraftInput => ({
  title: "Teenage Kicks",
  slug: "",
  writers: "John O'Neill",
  notes: "Recorded at Wizard Studios. Played by [John Peel](https://example.com/peel).",
  lyrics: "Are teenage dreams so hard to beat?\r\nEvery time she walks down the street\r\n\r\nI wanna hold her",
  ...input,
});

describe("Songs", () => {
  it("are added by Editors with their writers, notes and lyrics, as Drafts until published", async () => {
    const { editor, artist } = await givenTeam();
    const song = await createSong(db, editor, artist.id, form());
    const draft = (await editableSong(db, editor, artist.id, song.id)).draft;
    expect(draft).toEqual({
      slug: "teenage-kicks",
      title: "Teenage Kicks",
      writers: "John O'Neill",
      notes: [{ type: "paragraph", text: "Recorded at Wizard Studios. Played by [John Peel](https://example.com/peel)." }],
      lyrics: "Are teenage dreams so hard to beat?\nEvery time she walks down the street\n\nI wanna hold her",
    });
    expect(await liveSong(db, artist.id, "teenage-kicks")).toBeNull();

    await publishSong(db, editor, artist.id, song.id);
    expect(await liveSong(db, artist.id, "teenage-kicks")).toMatchObject({ title: "Teenage Kicks", writers: "John O'Neill" });
    expect((await listSongs(db, editor, artist.id)).items).toEqual([{ id: song.id, title: "Teenage Kicks", writers: "John O'Neill", editStatus: "published" }]);
  });

  it("keep changes in a Draft until published, which can be thrown away", async () => {
    const { editor, artist } = await givenTeam();
    const song = await createSong(db, editor, artist.id, form());
    await publishSong(db, editor, artist.id, song.id);
    await saveSongDraft(db, editor, artist.id, song.id, form({ writers: "Damian O'Neill" }));
    expect((await liveSong(db, artist.id, "teenage-kicks"))?.writers).toBe("John O'Neill");
    expect((await listSongs(db, editor, artist.id)).items[0]).toMatchObject({ writers: "Damian O'Neill", editStatus: "changed" });

    await discardSongDraft(db, editor, artist.id, song.id);
    expect((await editableSong(db, editor, artist.id, song.id)).draft.writers).toBe("John O'Neill");

    await unpublishSong(db, editor, artist.id, song.id);
    expect(await liveSong(db, artist.id, "teenage-kicks")).toBeNull();
    await deleteSong(db, editor, artist.id, song.id);
    expect((await listSongs(db, editor, artist.id)).items).toEqual([]);
  });

  it("refuse a missing title, a taken URL name and overlong lyrics, and Staff without Content rights", async () => {
    const { editor, designer, artist } = await givenTeam();
    await expect(createSong(db, editor, artist.id, form({ title: " " }))).rejects.toMatchObject({ code: "title-missing", field: "title" });
    await expect(createSong(db, editor, artist.id, form({ lyrics: "x".repeat(20_001) }))).rejects.toMatchObject({ code: "lyrics-too-long", field: "lyrics" });
    await expect(createSong(db, editor, artist.id, form({ notes: "[Bad](javascript:void)" }))).rejects.toMatchObject({ code: "rich-text-link-invalid", field: "notes" });
    await createSong(db, editor, artist.id, form());
    await expect(createSong(db, editor, artist.id, form({ slug: "teenage-kicks" }))).rejects.toMatchObject({ code: "slug-taken", field: "slug" });
    // A made-up URL name moves on to the next free one.
    const second = await createSong(db, editor, artist.id, form());
    expect((await editableSong(db, editor, artist.id, second.id)).draft.slug).toBe("teenage-kicks-2");
    await expect(createSong(db, designer, artist.id, form())).rejects.toMatchObject({ code: "not-permitted" });
  });

  it("refuse every problem in a form at once", async () => {
    const { editor, artist } = await givenTeam();
    await expect(createSong(db, editor, artist.id, form({ title: "x".repeat(121), slug: "Not a slug!", lyrics: "x".repeat(20_001) }))).rejects.toMatchObject({
      problems: [
        { field: "title", code: "title-too-long" },
        { field: "lyrics", code: "lyrics-too-long" },
        { field: "slug", code: "slug-invalid" },
      ],
    });
  });

  it("list A to Z on Sites, published ones of the Site's own Artist only", async () => {
    const { editor, artist, otherArtist } = await givenTeam();
    for (const title of ["Jimmy Jimmy", "my perfect cousin", "Here Comes the Summer"]) {
      const song = await createSong(db, editor, artist.id, form({ title }));
      await publishSong(db, editor, artist.id, song.id);
    }
    await createSong(db, editor, artist.id, form({ title: "A draft song" }));
    const other = await createSong(db, editor, otherArtist.id, form({ title: "Another band's song" }));
    await publishSong(db, editor, otherArtist.id, other.id);

    const page = await liveSongs(db, artist.id, { limit: 2, offset: 0 });
    expect(page.total).toBe(3);
    expect(page.songs.map((s) => s.title)).toEqual(["Here Comes the Summer", "Jimmy Jimmy"]);
    expect((await liveSongs(db, artist.id, { limit: 2, offset: 2 })).songs.map((s) => s.title)).toEqual(["my perfect cousin"]);
  });

  it("are found for track titles, live ones only", async () => {
    const { editor, artist } = await givenTeam();
    const kicks = await createSong(db, editor, artist.id, form());
    await publishSong(db, editor, artist.id, kicks.id);
    await createSong(db, editor, artist.id, form({ title: "Jimmy Jimmy" }));

    const found = await songsForTitles(db, artist.id, ["Teenage Kicks (Live)", "Jimmy Jimmy", "True Confessions"]);
    expect([...found.keys()]).toEqual(["Teenage Kicks (Live)"]);
    expect(found.get("Teenage Kicks (Live)")?.slug).toBe("teenage-kicks");
  });

  it("keeps a live Song's old URL name when a new one is published, so its old addresses still find it", async () => {
    const { editor, artist } = await givenTeam();
    const song = await createSong(db, editor, artist.id, form());
    await saveSongDraft(db, editor, artist.id, song.id, form({ slug: "kicks" }));
    // Never live under "teenage-kicks": nothing to keep.
    await publishSong(db, editor, artist.id, song.id);
    expect(await currentSlugOf(db, artist.id, "song", "teenage-kicks")).toBeNull();

    await saveSongDraft(db, editor, artist.id, song.id, form({ slug: "teenage-kicks" }));
    await publishSong(db, editor, artist.id, song.id);
    expect(await currentSlugOf(db, artist.id, "song", "kicks")).toBe("teenage-kicks");
    // Taking a name back stops keeping it as old.
    await saveSongDraft(db, editor, artist.id, song.id, form({ slug: "kicks" }));
    await publishSong(db, editor, artist.id, song.id);
    expect(await currentSlugOf(db, artist.id, "song", "kicks")).toBeNull();
    expect(await currentSlugOf(db, artist.id, "song", "teenage-kicks")).toBe("kicks");
  });

  it("list by title, writer, lyrics and status, newest first or A to Z", async () => {
    const { editor, artist } = await givenTeam();
    const kicks = await createSong(db, editor, artist.id, form({ title: "Teenage Kicks", writers: "John O'Neill", lyrics: "Are teenage dreams so hard to beat" }));
    await createSong(db, editor, artist.id, form({ title: "Jimmy Jimmy", writers: "Damian O'Neill", lyrics: "" }));
    await publishSong(db, editor, artist.id, kicks.id);
    const titles = async (filter: Record<string, string>) => (await listSongs(db, editor, artist.id, { filter })).items.map((s) => s.title);

    expect(await titles({})).toEqual(["Jimmy Jimmy", "Teenage Kicks"]);
    expect(await titles({ sort: "oldest" })).toEqual(["Teenage Kicks", "Jimmy Jimmy"]);
    expect(await titles({ q: "damian" })).toEqual(["Jimmy Jimmy"]);
    expect(await titles({ lyrics: "with" })).toEqual(["Teenage Kicks"]);
    expect(await titles({ lyrics: "without" })).toEqual(["Jimmy Jimmy"]);
    expect(await titles({ status: "live" })).toEqual(["Teenage Kicks"]);
    expect(await titles({ sort: "title" })).toEqual(["Jimmy Jimmy", "Teenage Kicks"]);
  });
});
