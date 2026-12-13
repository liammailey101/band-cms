import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import { lineupMembers } from "../db/schema";
import { mediaWithUsage, updateMedia, uploadMedia } from "../media/media";
import { diskStorage } from "../media/storage";
import { editableArtistProfile, liveArtistProfile, saveArtistProfile, socialLinkLabel, type ArtistProfileInput } from "./artist-profile";
import { addLineupMember, deleteLineupMember, listLineup, lineupNeedingAttention, lineupOf, reorderLineup, updateLineupMember } from "./lineup";
import { addPressQuote, deletePressQuote, pressQuotesOf, updatePressQuote } from "./press";

const db = useTestDb({ beforeEach, afterAll });

async function givenTeam() {
  const workspace = await givenWorkspace(db);
  const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const otherArtist = await givenArtist(db, { workspaceId: workspace.id, name: "Other Band" });
  await setStaffRoles(db, workspace.id, editor.id, { [artist.id]: "editor", [otherArtist.id]: "editor" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  const storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-profile-")));
  const png = await sharp({ create: { width: 30, height: 20, channels: 3, background: "#aa3355" } }).png().toBuffer();
  const image = async (artistId: string, altText = "The band", options: { tagged?: boolean } = {}) => {
    const item = await uploadMedia(db, editor, artistId, new File([new Uint8Array(png)], "photo.png", { type: "image/png" }), { storage });
    const tags = options.tagged === false ? undefined : { names: ["band"], createSimilar: true };
    if (altText || tags) await updateMedia(db, editor, artistId, item.id, { title: "photo", altText, decorative: false, tags });
    return item;
  };
  const pdf = () => uploadMedia(db, editor, artist.id, new File([new TextEncoder().encode("%PDF-1.7 rider")], "rider.pdf", { type: "application/pdf" }), { storage });
  return { editor, designer, artist, otherArtist, image, pdf };
}

const form = (input: Partial<ArtistProfileInput> = {}): ArtistProfileInput => ({
  shortBio: "",
  longBio: "",
  genre: "",
  logo: "",
  heroImages: [],
  socialLinks: "",
  supporterLinks: "",
  pressPhotos: [],
  techRider: "",
  bookingName: "",
  bookingEmail: "",
  bookingPhone: "",
  ...input,
});

describe("the Artist profile", () => {
  it("starts empty, and saves bios, genre, images, links, tech rider and booking contact, live at once", async () => {
    const { editor, artist, image, pdf } = await givenTeam();
    expect(await liveArtistProfile(db, artist.id)).toMatchObject({ name: "The Undertones", shortBio: "", longBio: [], socialLinks: [] });
    const [logo, hero, press] = [await image(artist.id), await image(artist.id), await image(artist.id)];
    const rider = await pdf();
    await saveArtistProfile(
      db,
      editor,
      artist.id,
      form({
        shortBio: " Derry punk legends. ",
        longBio: "## Early days\n\nFormed in 1975.\n\nStill going.",
        genre: "Punk / new wave",
        logo: logo.id,
        heroImages: [hero.id, hero.id],
        socialLinks: "https://www.instagram.com/theundertones\nhttps://x.com/undertones\nhttps://example.org/fans",
        supporterLinks: "Merch | https://shop.example.com",
        pressPhotos: [press.id],
        techRider: rider.id,
        bookingName: "Midnight Mango",
        bookingEmail: "bookings@example.com",
        bookingPhone: "+44 28 7126 0000",
      }),
    );
    const profile = await editableArtistProfile(db, editor, artist.id);
    expect(profile).toMatchObject({
      shortBio: "Derry punk legends.",
      longBio: [
        { type: "heading", level: 2, text: "Early days" },
        { type: "paragraph", text: "Formed in 1975." },
        { type: "paragraph", text: "Still going." },
      ],
      genre: "Punk / new wave",
      logo: logo.id,
      heroImages: [hero.id],
      socialLinks: [
        { label: "Instagram", url: "https://www.instagram.com/theundertones" },
        { label: "X", url: "https://x.com/undertones" },
        { label: "example.org", url: "https://example.org/fans" },
      ],
      supporterLinks: [{ label: "Merch", url: "https://shop.example.com" }],
      pressPhotos: [press.id],
      techRider: rider.id,
      booking: { name: "Midnight Mango", email: "bookings@example.com", phone: "+44 28 7126 0000" },
    });
    expect((await mediaWithUsage(db, editor, artist.id, rider.id)).content).toEqual([{ type: "profile", id: artist.id, title: "Artist profile" }]);
    await expect(updateMedia(db, editor, artist.id, hero.id, { title: "x", altText: "", decorative: false })).rejects.toMatchObject({ code: "alt-text-in-use" });
  });

  it.each([
    [{ shortBio: "x".repeat(501) }, "short-bio-too-long", "shortBio"],
    [{ genre: "x".repeat(101) }, "genre-too-long", "genre"],
    [{ socialLinks: "http://instagram.com/band" }, "profile-social-links-invalid", "socialLinks"],
    [{ supporterLinks: "https://ko-fi.com/band" }, "profile-supporter-links-invalid", "supporterLinks"],
    [{ bookingEmail: "not an email" }, "booking-invalid", "bookingEmail"],
    [{ bookingEmail: "a@b.co?bcc=x@y.z" }, "booking-invalid", "bookingEmail"],
    [{ bookingPhone: "call us" }, "booking-invalid", "bookingPhone"],
    [{ logo: "00000000-0000-0000-0000-000000000000" }, "media-not-found", "logo"],
  ])("refuses %j", async (change, code, field) => {
    const { editor, artist } = await givenTeam();
    await expect(saveArtistProfile(db, editor, artist.id, form(change))).rejects.toMatchObject({ code, field });
  });

  it("refuses every problem at once, and adds https:// to a link typed without it", async () => {
    const { editor, artist } = await givenTeam();
    await expect(saveArtistProfile(db, editor, artist.id, form({ genre: "x".repeat(101), bookingPhone: "call us", logo: "not-an-id" }))).rejects.toMatchObject({
      problems: [
        { field: "genre", code: "genre-too-long" },
        { field: "logo", code: "media-not-found" },
        { field: "bookingPhone", code: "booking-invalid" },
      ],
    });
    await saveArtistProfile(db, editor, artist.id, form({ socialLinks: "www.instagram.com/theundertones", supporterLinks: "Ko-fi | ko-fi.com/band" }));
    const saved = await editableArtistProfile(db, editor, artist.id);
    expect(saved.socialLinks.map((l) => l.url)).toEqual(["https://www.instagram.com/theundertones"]);
    expect(saved.supporterLinks).toEqual([{ label: "Ko-fi", url: "https://ko-fi.com/band" }]);
  });

  it("uses only the Artist's own described images and files, and only for Editors and owners", async () => {
    const { editor, designer, artist, otherArtist, image } = await givenTeam();
    const foreign = await image(otherArtist.id);
    const undescribed = await image(artist.id, "");
    await expect(saveArtistProfile(db, editor, artist.id, form({ heroImages: [foreign.id] }))).rejects.toMatchObject({ code: "media-not-found", field: "heroImages" });
    await expect(saveArtistProfile(db, editor, artist.id, form({ pressPhotos: [undescribed.id] }))).rejects.toMatchObject({ code: "image-needs-alt", field: "pressPhotos" });
    const untagged = await image(artist.id, "The band in a field", { tagged: false });
    await expect(saveArtistProfile(db, editor, artist.id, form({ heroImages: [untagged.id] }))).rejects.toMatchObject({ code: "media-needs-tag", field: "heroImages" });
    await expect(saveArtistProfile(db, editor, artist.id, form({ techRider: undescribed.id }))).rejects.toMatchObject({ code: "media-not-found", field: "techRider" });
    await expect(saveArtistProfile(db, designer, artist.id, form())).rejects.toMatchObject({ code: "not-permitted" });
  });

  it("names social links by the site they are on", () => {
    expect(socialLinkLabel("https://open.spotify.com/artist/1")).toBe("Spotify");
    expect(socialLinkLabel("https://www.facebook.com/band")).toBe("Facebook");
    expect(socialLinkLabel("https://band.bandcamp.com")).toBe("Bandcamp");
    expect(socialLinkLabel("https://www.bandsintown.com/a/1234-the-undertones")).toBe("Bandsintown");
    expect(socialLinkLabel("https://bnds.us/abc123")).toBe("Bandsintown");
    expect(socialLinkLabel("https://www.example.com/x")).toBe("example.com");
  });
});

describe("Line-up members", () => {
  it("refuse every problem at once", async () => {
    const { editor, artist } = await givenTeam();
    await expect(addLineupMember(db, editor, artist.id, { name: " ", role: "x".repeat(201), photo: "", bio: "x".repeat(5001), current: true })).rejects.toMatchObject({
      problems: [
        { field: "name", code: "name-missing" },
        { field: "role", code: "name-too-long" },
        { field: "photo", code: "member-photo-missing" },
        { field: "bio", code: "member-invalid" },
      ],
    });
    await expect(addLineupMember(db, editor, artist.id, { name: "Damian", role: " ", photo: "", bio: "", current: true })).rejects.toMatchObject({
      problems: [
        { field: "role", code: "member-role-missing" },
        { field: "photo", code: "member-photo-missing" },
      ],
    });
  });

  it("need a described, tagged photo; those saved before the rules show Needs attention", async () => {
    const { editor, artist, image } = await givenTeam();
    const untagged = await image(artist.id, "Damian at the drums", { tagged: false });
    await expect(addLineupMember(db, editor, artist.id, { name: "Billy Doherty", role: "Drums", photo: untagged.id, bio: "", current: true })).rejects.toMatchObject({
      problems: [{ field: "photo", code: "media-needs-tag" }],
    });
    const ready = await addLineupMember(db, editor, artist.id, { name: "Billy Doherty", role: "Drums", photo: (await image(artist.id, "Billy at the drums")).id, bio: "", current: true });
    // Moved across from an old site: no photo, no role.
    const [old] = await db.insert(lineupMembers).values({ artistId: artist.id, name: "Mickey Bradley", role: "", photo: null, bio: "", current: true, position: 5 }).returning();

    const attention = await lineupNeedingAttention(db, artist.id, await lineupOf(db, artist.id));
    expect(attention.has(ready.id)).toBe(false);
    expect(attention.get(old.id)).toEqual([
      { field: "role", code: "member-role-missing" },
      { field: "photo", code: "member-photo-missing" },
    ]);
  });

  it("are added at the end, edited, reordered and deleted", async () => {
    const { editor, artist, image } = await givenTeam();
    const photo = await image(artist.id, "Feargal on stage");
    const feargal = await addLineupMember(db, editor, artist.id, { name: " Feargal Sharkey ", role: "Vocals", photo: photo.id, bio: "", current: false });
    const john = await addLineupMember(db, editor, artist.id, { name: "John O'Neill", role: "Guitar", photo: (await image(artist.id)).id, bio: "Songwriter.", current: true });
    const paul = await addLineupMember(db, editor, artist.id, { name: "Paul McLoone", role: "Vocals", photo: (await image(artist.id)).id, bio: "", current: true });
    expect((await lineupOf(db, artist.id)).map((m) => m.name)).toEqual(["Feargal Sharkey", "John O'Neill", "Paul McLoone"]);

    await reorderLineup(db, editor, artist.id, [paul.id, feargal.id, john.id]);
    expect((await listLineup(db, editor, artist.id)).map((m) => m.name)).toEqual(["Paul McLoone", "Feargal Sharkey", "John O'Neill"]);
    await expect(reorderLineup(db, editor, artist.id, [paul.id, john.id])).rejects.toMatchObject({ code: "member-order-invalid" });

    await updateLineupMember(db, editor, artist.id, john.id, { name: "John O'Neill", role: "Guitar, songwriting", photo: john.photo!, bio: "", current: true });
    expect((await lineupOf(db, artist.id))[2]).toMatchObject({ role: "Guitar, songwriting", bio: "" });
    expect((await mediaWithUsage(db, editor, artist.id, photo.id)).content).toEqual([{ type: "lineup-member", id: feargal.id, title: "Feargal Sharkey" }]);

    await deleteLineupMember(db, editor, artist.id, feargal.id);
    expect((await lineupOf(db, artist.id)).map((m) => m.name)).toEqual(["Paul McLoone", "John O'Neill"]);
    // A member added after a delete still goes last.
    await addLineupMember(db, editor, artist.id, { name: "Mickey Bradley", role: "Bass", photo: (await image(artist.id)).id, bio: "", current: true });
    expect((await lineupOf(db, artist.id)).at(-1)?.name).toBe("Mickey Bradley");
  });

  it("refuse a missing name, an undescribed or foreign photo, other Artists' members, and Designers", async () => {
    const { editor, designer, artist, otherArtist, image } = await givenTeam();
    const blank = { name: "Damian", role: "Guitar", photo: (await image(artist.id)).id, bio: "", current: true };
    await expect(addLineupMember(db, editor, artist.id, { ...blank, name: " " })).rejects.toMatchObject({ code: "name-missing", field: "name" });
    await expect(addLineupMember(db, editor, artist.id, { ...blank, photo: (await image(artist.id, "")).id })).rejects.toMatchObject({ code: "image-needs-alt", field: "photo" });
    await expect(addLineupMember(db, editor, artist.id, { ...blank, photo: (await image(otherArtist.id)).id })).rejects.toMatchObject({ code: "media-not-found" });
    await expect(addLineupMember(db, designer, artist.id, blank)).rejects.toMatchObject({ code: "not-permitted" });
    const theirs = await addLineupMember(db, editor, otherArtist.id, { ...blank, photo: (await image(otherArtist.id)).id });
    await expect(updateLineupMember(db, editor, artist.id, theirs.id, blank)).rejects.toMatchObject({ code: "member-not-found" });
  });
});

describe("press quotes", () => {
  it("refuse every problem at once", async () => {
    const { editor, artist } = await givenTeam();
    await expect(addPressQuote(db, editor, artist.id, { outlet: "", quote: "", link: "http://nme.example", date: "1979-02-30" })).rejects.toMatchObject({
      problems: [
        { field: "outlet", code: "name-missing" },
        { field: "quote", code: "press-quote-invalid" },
        { field: "link", code: "press-link-invalid" },
        { field: "date", code: "press-date-invalid" },
      ],
    });
  });

  it("are listed newest first with undated ones last, and can be edited and deleted", async () => {
    const { editor, artist } = await givenTeam();
    const old = await addPressQuote(db, editor, artist.id, { outlet: "NME", quote: "Brilliant.", link: "https://nme.example/1", date: "1979-05-01" });
    await addPressQuote(db, editor, artist.id, { outlet: "Hot Press", quote: "Still great.", link: "", date: "" });
    await addPressQuote(db, editor, artist.id, { outlet: "The Guardian", quote: "Perfect pop.", link: "", date: "2016-03-10" });
    expect((await pressQuotesOf(db, artist.id, 10)).map((q) => q.outlet)).toEqual(["The Guardian", "NME", "Hot Press"]);
    await updatePressQuote(db, editor, artist.id, old.id, { outlet: "NME", quote: "Brilliant pop.", link: "", date: "1979-05-01" });
    expect((await pressQuotesOf(db, artist.id, 10))[1]).toMatchObject({ quote: "Brilliant pop.", link: null });
    await deletePressQuote(db, editor, artist.id, old.id);
    expect(await pressQuotesOf(db, artist.id, 10)).toHaveLength(2);
  });

  it.each([
    [{ outlet: "" }, "name-missing", "outlet"],
    [{ quote: "" }, "press-quote-invalid", "quote"],
    [{ link: "http://insecure.example" }, "press-link-invalid", "link"],
    [{ date: "1979-02-30" }, "press-date-invalid", "date"],
  ])("refuse %j", async (change, code, field) => {
    const { editor, artist } = await givenTeam();
    await expect(addPressQuote(db, editor, artist.id, { outlet: "NME", quote: "Great.", link: "", date: "", ...change })).rejects.toMatchObject({ code, field });
  });
});
