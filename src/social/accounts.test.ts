import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { setSitePlan } from "../billing/plan";
import { artistRoles, socialAccounts } from "../db/schema";
import {
  chooseMetaPage,
  connectionDestination,
  disconnectSocialAccount,
  markNeedsReconnect,
  offeredMetaPages,
  receiveMetaPages,
  socialAccountsForStaff,
  startMetaConnection,
} from "./accounts";
import { type MetaGateway, type MetaPage } from "./meta";
import { SocialNetworkError } from "./network-error";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-13T12:00:00Z");
const redirectUri = "https://admin.test/_social/meta/callback";

const PAGES: MetaPage[] = [
  { id: "page-1", name: "The Undertones", accessToken: "page-token-1", instagram: { id: "ig-1", username: "theundertones" } },
  { id: "page-2", name: "Feargal's fan page", accessToken: "page-token-2", instagram: null },
];

function fakeMeta(pages: MetaPage[] | SocialNetworkError = PAGES): MetaGateway & { states: string[] } {
  const states: string[] = [];
  return {
    states,
    authorizeUrl({ state }) {
      states.push(state);
      return `https://www.facebook.test/dialog?state=${state}`;
    },
    async pagesFor({ code }) {
      if (pages instanceof SocialNetworkError) throw pages;
      if (code !== "good-code") throw new SocialNetworkError("auth", "bad code");
      return pages;
    },
  };
}

async function given(options: { plus?: boolean } = {}) {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@mm.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" });
  if (options.plus ?? true) await setSitePlan(db, workspace.id, site.id, "plus", null);
  const actor = { id: owner.id, workspaceId: workspace.id, isOwner: true };
  return { workspace, owner, artist, site, actor };
}

async function connect(actor: { id: string; workspaceId: string; isOwner: boolean }, artistId: string, meta = fakeMeta()) {
  await startMetaConnection(db, actor, artistId, meta, redirectUri, { now });
  const state = meta.states.at(-1)!;
  await receiveMetaPages(db, actor, artistId, { state, code: "good-code" }, meta, redirectUri, { now });
  return state;
}

describe("an Artist's Social accounts", () => {
  it("connects the picked Facebook Page and its Instagram account, keeping the token encrypted", async () => {
    const { workspace, artist, actor } = await given();
    const meta = fakeMeta();
    const url = await startMetaConnection(db, actor, artist.id, meta, redirectUri, { now });
    const state = meta.states[0];
    expect(url).toBe(`https://www.facebook.test/dialog?state=${state}`);
    expect(await connectionDestination(db, state, { now })).toEqual({ workspaceSlug: workspace.slug, artistId: artist.id });

    expect(await receiveMetaPages(db, actor, artist.id, { state, code: "good-code" }, meta, redirectUri, { now })).toBe(2);
    expect(await offeredMetaPages(db, actor, artist.id, state, { now })).toEqual([
      { id: "page-1", name: "The Undertones", instagram: "theundertones" },
      { id: "page-2", name: "Feargal's fan page", instagram: null },
    ]);
    expect(await chooseMetaPage(db, actor, artist.id, { state, pageId: "page-1" }, { now })).toEqual({ instagram: true });

    const screen = await socialAccountsForStaff(db, actor, artist.id);
    expect(screen.available).toBe(true);
    expect(screen.accounts.map((a) => [a.network, a.name, a.needsReconnect]).sort()).toEqual([
      ["facebook", "The Undertones", false],
      ["instagram", "@theundertones", false],
    ]);
    const rows = await db.select().from(socialAccounts);
    expect(rows.every((row) => !row.accessTokenEncrypted.includes("page-token"))).toBe(true);
    // The connection is used up.
    await expect(offeredMetaPages(db, actor, artist.id, state, { now })).rejects.toMatchObject({ code: "social-connection-expired" });
  });

  it("drops Instagram when the newly picked Page has none linked", async () => {
    const { artist, actor } = await given();
    await chooseMetaPage(db, actor, artist.id, { state: await connect(actor, artist.id), pageId: "page-1" }, { now });
    expect(await chooseMetaPage(db, actor, artist.id, { state: await connect(actor, artist.id), pageId: "page-2" }, { now })).toEqual({ instagram: false });
    expect((await socialAccountsForStaff(db, actor, artist.id)).accounts.map((a) => a.network)).toEqual(["facebook"]);
  });

  it("needs the Artist's Main Site on Plus, and Meta set up", async () => {
    const { artist, actor } = await given({ plus: false });
    expect((await socialAccountsForStaff(db, actor, artist.id)).available).toBe(false);
    await expect(startMetaConnection(db, actor, artist.id, fakeMeta(), redirectUri, { now })).rejects.toMatchObject({ code: "social-needs-plus" });
    await expect(startMetaConnection(db, actor, artist.id, null, redirectUri, { now })).rejects.toMatchObject({ code: "social-not-configured" });
  });

  it("is for owners and the Artist's Editors only", async () => {
    const { workspace, artist } = await given();
    const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@mm.test" });
    await db.insert(artistRoles).values({ staffId: designer.id, artistId: artist.id, role: "designer" });
    const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@mm.test" });
    await db.insert(artistRoles).values({ staffId: editor.id, artistId: artist.id, role: "editor" });
    await expect(socialAccountsForStaff(db, { id: designer.id, workspaceId: workspace.id, isOwner: false }, artist.id)).rejects.toMatchObject({ code: "not-permitted" });
    await expect(socialAccountsForStaff(db, { id: editor.id, workspaceId: workspace.id, isOwner: false }, artist.id)).resolves.toMatchObject({ available: true });
  });

  it("keeps a connection to the Staff member and Artist who started it, for an hour", async () => {
    const { workspace, artist, actor } = await given();
    const meta = fakeMeta();
    await startMetaConnection(db, actor, artist.id, meta, redirectUri, { now });
    const state = meta.states[0];
    const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@mm.test" });
    await db.insert(artistRoles).values({ staffId: editor.id, artistId: artist.id, role: "editor" });
    const other = { id: editor.id, workspaceId: workspace.id, isOwner: false };
    await expect(receiveMetaPages(db, other, artist.id, { state, code: "good-code" }, meta, redirectUri, { now })).rejects.toMatchObject({ code: "social-connection-expired" });
    const later = new Date(now.getTime() + 61 * 60 * 1000);
    expect(await connectionDestination(db, state, { now: later })).toBeNull();
    await expect(receiveMetaPages(db, actor, artist.id, { state, code: "good-code" }, meta, redirectUri, { now: later })).rejects.toMatchObject({ code: "social-connection-expired" });
    expect(await connectionDestination(db, "made-up", { now })).toBeNull();
  });

  it("explains when Facebook refuses or can't be reached", async () => {
    const { artist, actor } = await given();
    const meta = fakeMeta();
    await startMetaConnection(db, actor, artist.id, meta, redirectUri, { now });
    await expect(receiveMetaPages(db, actor, artist.id, { state: meta.states[0], code: "bad" }, meta, redirectUri, { now })).rejects.toMatchObject({ code: "social-connection-refused" });
    const down = fakeMeta(new SocialNetworkError("unavailable", "timeout"));
    await startMetaConnection(db, actor, artist.id, down, redirectUri, { now });
    await expect(receiveMetaPages(db, actor, artist.id, { state: down.states[0], code: "good-code" }, down, redirectUri, { now })).rejects.toMatchObject({ code: "social-service-unavailable" });
  });

  it("refuses a Page that wasn't offered, disconnects, and flags tokens the network refused", async () => {
    const { artist, actor } = await given();
    const state = await connect(actor, artist.id);
    await expect(chooseMetaPage(db, actor, artist.id, { state, pageId: "page-9" }, { now })).rejects.toMatchObject({ code: "social-page-missing", field: "page" });
    await chooseMetaPage(db, actor, artist.id, { state, pageId: "page-1" }, { now });
    await markNeedsReconnect(db, artist.id, "instagram", { now });
    expect((await socialAccountsForStaff(db, actor, artist.id)).accounts.find((a) => a.network === "instagram")?.needsReconnect).toBe(true);
    // Connecting again clears it.
    await chooseMetaPage(db, actor, artist.id, { state: await connect(actor, artist.id), pageId: "page-1" }, { now });
    expect((await socialAccountsForStaff(db, actor, artist.id)).accounts.every((a) => !a.needsReconnect)).toBe(true);
    await disconnectSocialAccount(db, actor, artist.id, "instagram");
    expect((await socialAccountsForStaff(db, actor, artist.id)).accounts).toEqual([]);
    await expect(disconnectSocialAccount(db, actor, artist.id, "x")).rejects.toMatchObject({ code: "social-network-unknown" });
  });
});
