import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { artistRoles, bandsintownConnections, gigs } from "../db/schema";
import { setLogSink } from "../observability/log";
import {
  bandsintownForStaff,
  connectBandsintown,
  decideBandsintownChanges,
  disconnectBandsintown,
  gigFieldsOfEvent,
  pendingBandsintownChanges,
  syncAllBandsintown,
  syncBandsintownNow,
  type Fetch,
} from "./bandsintown";
import { deleteGig, saveGigDraft } from "./gigs";

const db = useTestDb({ beforeEach, afterAll });
const KEY = "abc123secretkey";
const now = new Date("2026-12-10T12:00:00Z");

const event = (id: number, overrides: Record<string, unknown> = {}) => ({
  id: String(id),
  datetime: "2027-03-02T20:00:00",
  url: `https://www.bandsintown.com/e/${id}`,
  title: "",
  venue: { name: "Ulster Hall", city: "Belfast", country: "United Kingdom" },
  lineup: ["The Undertones", "Rudi"],
  offers: [{ type: "Tickets", url: `https://www.bandsintown.com/t/${id}`, status: "available" }],
  ...overrides,
});

/** A stand-in for Bandsintown's API, answering from the events given. */
function fakeBandsintown(state: { events: unknown[]; status?: number }) {
  const calls: string[] = [];
  const fetcher: Fetch = async (input) => {
    const url = new URL(String(input));
    calls.push(url.pathname);
    if (state.status) return new Response(JSON.stringify({ errorMessage: "nope" }), { status: state.status });
    if (url.searchParams.get("app_id") !== KEY) return new Response(JSON.stringify({ errorMessage: "[NotAuthorized] The application was not recognized." }), { status: 403 });
    if (url.pathname.endsWith("/events")) return new Response(JSON.stringify(state.events));
    return new Response(JSON.stringify({ id: "510", name: "The Undertones" }));
  };
  return { fetcher, calls };
}

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

async function given() {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  return { workspace, owner, artist };
}

const connectForm = form({ bandsintownArtist: "The Undertones", apiKey: KEY, publishNew: "on" });

describe("reading a Bandsintown event", () => {
  it("takes the local date and time, venue, ticket link, status and support acts", () => {
    expect(gigFieldsOfEvent(event(1), ["The Undertones"], now)).toEqual({
      date: "2027-03-02",
      time: "20:00",
      venue: "Ulster Hall",
      city: "Belfast",
      country: "United Kingdom",
      ticketUrl: "https://www.bandsintown.com/t/1",
      status: "on-sale",
      supportActs: ["Rudi"],
    });
    expect(gigFieldsOfEvent(event(2, { offers: [{ type: "Tickets", url: "https://x.test/t", status: "sold out" }] }), ["The Undertones"], now)?.status).toBe("sold-out");
    expect(gigFieldsOfEvent(event(3, { offers: [], on_sale_datetime: "2027-01-01T10:00:00" }), ["The Undertones"], now)).toMatchObject({ status: "tickets-soon", ticketUrl: "https://www.bandsintown.com/e/3" });
    expect(gigFieldsOfEvent(event(4, { venue: {} }), ["The Undertones"], now)).toBeNull();
    // Tickets listed but not on sale yet, and the Artist under its Bandsintown name, left out of support.
    expect(gigFieldsOfEvent(event(6, { on_sale_datetime: "2027-01-01T10:00:00", lineup: ["Undertones", "Rudi"] }), ["The Undertones", "Undertones"], now)).toMatchObject({ status: "tickets-soon", supportActs: ["Rudi"] });
  });
});

describe("connecting Bandsintown", () => {
  it("names both the artist and the key when both are missing, without asking Bandsintown", async () => {
    const { owner, artist } = await given();
    const service = fakeBandsintown({ events: [] });

    await expect(connectBandsintown(db, owner, artist.id, form({ bandsintownArtist: " ", apiKey: "" }), { fetch: service.fetcher, now })).rejects.toMatchObject({
      problems: [
        { field: "bandsintownArtist", code: "bandsintown-artist-missing" },
        { field: "apiKey", code: "bandsintown-key-invalid" },
      ],
    });
    expect(service.calls).toEqual([]);
  });

  it("checks the name and key with Bandsintown, keeps the key encrypted, and imports upcoming Gigs live", async () => {
    const { owner, artist } = await given();
    const service = fakeBandsintown({ events: [event(1), event(2, { datetime: "2027-03-03T19:30:00", venue: { name: "Barrowland", city: "Glasgow", country: "United Kingdom" } })] });
    const logs: string[] = [];
    setLogSink((line) => logs.push(line));
    try {
      await expect(connectBandsintown(db, owner, artist.id, form({ bandsintownArtist: "The Undertones", apiKey: "wrong" }), { fetch: service.fetcher, now })).rejects.toMatchObject({
        code: "bandsintown-key-invalid",
        field: "apiKey",
      });
      expect(await connectBandsintown(db, owner, artist.id, connectForm, { fetch: service.fetcher, now })).toEqual({ added: 2, updated: 0, held: 0 });
    } finally {
      setLogSink(null);
    }
    expect(service.calls).toContain("/artists/The%20Undertones/events");
    const [stored] = await db.select().from(bandsintownConnections);
    expect(stored.apiKeyEncrypted).not.toContain(KEY);
    expect(logs.join("\n")).not.toContain(KEY);
    const saved = await db.select().from(gigs).orderBy(gigs.date);
    expect(saved.map((g) => [g.slug, g.venue, g.time, g.publishedAt?.toISOString(), g.draft])).toEqual([
      ["2027-03-02-ulster-hall", "Ulster Hall", "20:00", now.toISOString(), null],
      ["2027-03-03-barrowland", "Barrowland", "19:30", now.toISOString(), null],
    ]);
    expect((await bandsintownForStaff(db, owner, artist.id)).connection).toMatchObject({ bandsintownArtist: "The Undertones", lastSyncCounts: { added: 2 } });
  });

  it("adds new Gigs as Drafts when asked, and is for owners and Editors only", async () => {
    const { workspace, owner, artist } = await given();
    const designer = await givenStaff(db, { workspaceId: workspace.id, email: "d@x.test" });
    await db.insert(artistRoles).values({ artistId: artist.id, staffId: designer.id, role: "designer" });
    const service = fakeBandsintown({ events: [event(1)] });
    await expect(connectBandsintown(db, designer, artist.id, connectForm, { fetch: service.fetcher })).rejects.toMatchObject({ code: "not-permitted" });
    await connectBandsintown(db, owner, artist.id, form({ bandsintownArtist: "The Undertones", apiKey: KEY }), { fetch: service.fetcher, now });
    const [gig] = await db.select().from(gigs);
    expect(gig.publishedAt).toBeNull();
    expect(gig.draft?.venue).toBe("Ulster Hall");
  });
});

describe("keeping Gigs in sync", () => {
  it("takes Bandsintown's changes for Gigs nobody edited, and adds new events", async () => {
    const { owner, artist } = await given();
    const state = { events: [event(1)] as unknown[] };
    const service = fakeBandsintown(state);
    await connectBandsintown(db, owner, artist.id, connectForm, { fetch: service.fetcher, now });
    state.events = [event(1, { offers: [{ type: "Tickets", url: "https://www.bandsintown.com/t/1", status: "sold out" }] }), event(5, { datetime: "2027-04-01T20:00:00" })];
    expect(await syncAllBandsintown(db, { fetch: service.fetcher, now })).toEqual({ artists: 1, failed: 0 });
    const saved = await db.select().from(gigs).orderBy(gigs.date);
    expect(saved.map((g) => [g.date, g.status, g.draft])).toEqual([
      ["2027-03-02", "sold-out", null],
      ["2027-04-01", "on-sale", null],
    ]);
  });

  it("never overwrites a Gig edited by hand: Bandsintown's version waits for Staff to take or keep", async () => {
    const { owner, artist } = await given();
    const state = { events: [event(1)] as unknown[] };
    const service = fakeBandsintown(state);
    await connectBandsintown(db, owner, artist.id, connectForm, { fetch: service.fetcher, now });
    const [gig] = await db.select().from(gigs);
    await saveGigDraft(db, owner, artist.id, gig.id, {
      slug: gig.slug, date: gig.date, time: "19:00", venue: "Ulster Hall", city: "Belfast", country: "United Kingdom",
      ticketUrl: gig.ticketUrl ?? "", status: "on-sale", supportActs: "Rudi", setList: "Teenage Kicks", galleryUrl: "",
    });

    state.events = [event(1, { datetime: "2027-03-02T21:00:00" })];
    expect(await syncBandsintownNow(db, owner, artist.id, { fetch: service.fetcher, now })).toEqual({ added: 0, updated: 0, held: 1 });
    const [held] = await db.select().from(gigs);
    expect(held.draft?.time).toBe("19:00");
    expect(held.time).toBe("20:00");
    expect(await pendingBandsintownChanges(db, artist.id, gig.id)).toEqual([{ key: "time", now: "19:00", bandsintown: "21:00" }]);
    expect((await bandsintownForStaff(db, owner, artist.id)).held).toEqual([{ id: gig.id, date: "2027-03-02", venue: "Ulster Hall", city: "Belfast" }]);
    // Asked once: the same change isn't counted again.
    expect(await syncBandsintownNow(db, owner, artist.id, { fetch: service.fetcher, now })).toEqual({ added: 0, updated: 0, held: 0 });

    await decideBandsintownChanges(db, owner, artist.id, gig.id, "take");
    const [taken] = await db.select().from(gigs);
    expect(taken).toMatchObject({ time: "20:00", draft: { time: "21:00", setList: ["Teenage Kicks"] }, bandsintownPending: null });
    await expect(decideBandsintownChanges(db, owner, artist.id, gig.id, "keep")).rejects.toMatchObject({ code: "bandsintown-nothing-pending" });
  });

  it("keeping your version asks again only when Bandsintown changes the Gig again", async () => {
    const { owner, artist } = await given();
    const state = { events: [event(1)] as unknown[] };
    const service = fakeBandsintown(state);
    await connectBandsintown(db, owner, artist.id, connectForm, { fetch: service.fetcher, now });
    const [gig] = await db.select().from(gigs);
    await db.update(gigs).set({ venue: "The Ulster Hall" }).where(eq(gigs.id, gig.id));
    state.events = [event(1, { datetime: "2027-03-02T21:00:00" })];
    await syncBandsintownNow(db, owner, artist.id, { fetch: service.fetcher, now });
    await decideBandsintownChanges(db, owner, artist.id, gig.id, "keep");
    expect(await syncBandsintownNow(db, owner, artist.id, { fetch: service.fetcher, now })).toEqual({ added: 0, updated: 0, held: 0 });
    expect((await db.select().from(gigs))[0]).toMatchObject({ venue: "The Ulster Hall", time: "20:00" });
    state.events = [event(1, { datetime: "2027-03-02T22:00:00" })];
    expect(await syncBandsintownNow(db, owner, artist.id, { fetch: service.fetcher, now })).toMatchObject({ held: 1 });
  });

  it("doesn't add back a Gig Staff deleted, and records a failed sync for the screen", async () => {
    const { owner, artist } = await given();
    const state: { events: unknown[]; status?: number } = { events: [event(1)] };
    const service = fakeBandsintown(state);
    await connectBandsintown(db, owner, artist.id, connectForm, { fetch: service.fetcher, now });
    const [gig] = await db.select().from(gigs);
    await deleteGig(db, owner, artist.id, gig.id);
    expect(await syncBandsintownNow(db, owner, artist.id, { fetch: service.fetcher, now })).toEqual({ added: 0, updated: 0, held: 0 });
    expect(await db.select().from(gigs)).toHaveLength(0);

    state.status = 503;
    await expect(syncBandsintownNow(db, owner, artist.id, { fetch: service.fetcher, now })).rejects.toMatchObject({ code: "bandsintown-unavailable" });
    expect((await bandsintownForStaff(db, owner, artist.id)).connection?.lastSyncError).toBe("bandsintown-unavailable");

    await disconnectBandsintown(db, owner, artist.id);
    expect((await bandsintownForStaff(db, owner, artist.id)).connection).toBeNull();
    expect((await db.select().from(bandsintownConnections))[0].apiKeyEncrypted).toBeNull();
    await expect(syncBandsintownNow(db, owner, artist.id, { fetch: service.fetcher, now })).rejects.toMatchObject({ code: "bandsintown-not-connected" });
    expect(await syncAllBandsintown(db, { fetch: service.fetcher, now })).toEqual({ artists: 0, failed: 0 });

    // Reconnecting the same Bandsintown artist still remembers the deleted Gig.
    state.status = undefined;
    expect(await connectBandsintown(db, owner, artist.id, connectForm, { fetch: service.fetcher, now })).toEqual({ added: 0, updated: 0, held: 0 });
    expect(await db.select().from(gigs)).toHaveLength(0);
  });

  it("takes Bandsintown's changes into a published Gig without publishing its unpublished Draft", async () => {
    const { owner, artist } = await given();
    const state = { events: [event(1)] as unknown[] };
    const service = fakeBandsintown(state);
    await connectBandsintown(db, owner, artist.id, connectForm, { fetch: service.fetcher, now });
    const [gig] = await db.select().from(gigs);
    await saveGigDraft(db, owner, artist.id, gig.id, {
      slug: "renamed", date: gig.date, time: "20:00", venue: "Ulster Hall", city: "Belfast", country: "United Kingdom",
      ticketUrl: gig.ticketUrl ?? "", status: "on-sale", supportActs: "Rudi", setList: "Teenage Kicks", galleryUrl: "",
    });
    state.events = [event(1, { datetime: "2027-03-02T21:00:00" })];
    expect(await syncBandsintownNow(db, owner, artist.id, { fetch: service.fetcher, now })).toEqual({ added: 0, updated: 1, held: 0 });
    const [synced] = await db.select().from(gigs);
    expect(synced).toMatchObject({ slug: gig.slug, setList: [], time: "21:00", draft: { slug: "renamed", setList: ["Teenage Kicks"], time: "21:00" } });
    // Draft and live now agree with Bandsintown, so the next change is taken too, not held.
    state.events = [event(1, { datetime: "2027-03-02T22:00:00" })];
    expect(await syncBandsintownNow(db, owner, artist.id, { fetch: service.fetcher, now })).toEqual({ added: 0, updated: 1, held: 0 });
  });

  it("says so when connecting worked but the first sync didn't", async () => {
    const { owner, artist } = await given();
    const service = fakeBandsintown({ events: [] });
    const failing: Fetch = async (input, init) => (String(input).includes("/events") ? new Response("{}", { status: 500 }) : service.fetcher(input, init));
    await expect(connectBandsintown(db, owner, artist.id, connectForm, { fetch: failing, now })).rejects.toMatchObject({ code: "bandsintown-unavailable" });
    expect((await bandsintownForStaff(db, owner, artist.id)).connection?.lastSyncError).toBe("bandsintown-unavailable");
  });
});
