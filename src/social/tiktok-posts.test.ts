import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenPhoto, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite, setContributorSettings } from "../admin/artists";
import { DEFAULT_WIREFRAMES } from "../wireframes/wireframes";
import { setStaffRoles } from "../admin/staff";
import { setSitePlan } from "../billing/plan";
import { newsPosts, socialAccounts, socialPostTargets, videoGalleries, type TikTokChoices } from "../db/schema";
import { mediaKeys, diskStorage, type MediaStorage } from "../media/storage";
import { decryptSecret, encryptSecret } from "../security/secrets";
import { finishTikTokConnection, startTikTokConnection, usableToken } from "./accounts";
import { SocialNetworkError } from "./network-error";
import { sendSocialPost, socialPanelFor } from "./posts";
import { makeSocialPublisher, type PublishInput, type SocialPublisher } from "./publisher";
import { socialRequestPanelFor } from "./requests";
import type { CreatorInfo, TikTokGateway } from "./tiktok";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2026-12-13T12:00:00Z");
const adminOrigin = "http://admin.bandcms.localhost:3000";
let storage: MediaStorage;

beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-tiktok-")));
});

const creator: CreatorInfo = { username: "theundertones", nickname: "The Undertones", privacyLevels: ["PUBLIC_TO_EVERYONE", "SELF_ONLY"], commentDisabled: true, duetDisabled: false, stitchDisabled: false, maxVideoSeconds: 600 };
const choices: TikTokChoices = { privacyLevel: "SELF_ONLY", allowComment: true, allowDuet: true, allowStitch: false, yourBrand: false, brandedContent: false };

function fakeTikTok(overrides: Partial<TikTokGateway> = {}): TikTokGateway & { photos: unknown[]; videos: { contentType: string; size: number; choices: TikTokChoices }[]; refreshed: string[] } {
  const photos: unknown[] = [];
  const videos: { contentType: string; size: number; choices: TikTokChoices }[] = [];
  const refreshed: string[] = [];
  return {
    photos,
    videos,
    refreshed,
    authorizeUrl: ({ state }) => `https://www.tiktok.test/auth?state=${state}`,
    async exchangeCode() {
      return { openId: "open-1", accessToken: "at-1", refreshToken: "rt-1", expiresAt: new Date(now.getTime() + 86400_000), refreshExpiresAt: new Date(now.getTime() + 365 * 86400_000) };
    },
    async refresh(token) {
      refreshed.push(token);
      return { openId: "open-1", accessToken: "at-2", refreshToken: "rt-2", expiresAt: new Date(now.getTime() + 86400_000), refreshExpiresAt: new Date(now.getTime() + 365 * 86400_000) };
    },
    async creatorInfo() {
      return creator;
    },
    async postPhoto(input) {
      photos.push(input);
      return { publishId: "p1" };
    },
    async postVideo({ contentType, video, choices: chosen }) {
      videos.push({ contentType, size: video.length, choices: chosen });
      return { publishId: "v1" };
    },
    ...overrides,
  };
}

function recordingPublisher(): SocialPublisher & { sent: PublishInput[] } {
  const sent: PublishInput[] = [];
  return { sent, async publish(input) { sent.push(input); return { url: null }; } };
}

const mailer = { async send() {} };

async function given(options: { tokenExpiresAt?: Date; image?: boolean } = {}) {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@mm.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" }, { wireframes: DEFAULT_WIREFRAMES });
  await setSitePlan(db, workspace.id, site.id, "plus", null);
  await db.insert(socialAccounts).values({
    artistId: artist.id,
    network: "tiktok",
    externalId: "open-1",
    name: "@theundertones",
    accessTokenEncrypted: encryptSecret("at-1"),
    refreshTokenEncrypted: encryptSecret("rt-1"),
    tokenExpiresAt: options.tokenExpiresAt ?? new Date(now.getTime() + 3600_000),
  });
  const photo = options.image === false ? null : await givenPhoto(db, artist.id);
  const [post] = await db.insert(newsPosts).values({ artistId: artist.id, slug: "new-album", title: "New album announced", summary: "Out in March.", coverImage: photo?.id ?? null, publishedAt: new Date("2026-12-12T09:00:00Z") }).returning();
  return { workspace, owner, artist, site, post, actor: { id: owner.id, workspaceId: workspace.id, isOwner: true } };
}

describe("connecting TikTok", () => {
  it("makes the signed-in TikTok account the Artist's, with both tokens encrypted", async () => {
    const g = await given();
    await db.delete(socialAccounts);
    const tiktok = fakeTikTok();
    const url = await startTikTokConnection(db, g.actor, g.artist.id, tiktok, "https://admin.test/_social/tiktok/callback", { now });
    const state = new URL(url).searchParams.get("state")!;
    await finishTikTokConnection(db, g.actor, g.artist.id, { state, code: "c1" }, tiktok, "https://admin.test/_social/tiktok/callback", { now });
    const [account] = await db.select().from(socialAccounts);
    expect(account).toMatchObject({ network: "tiktok", externalId: "open-1", name: "@theundertones" });
    expect(account.accessTokenEncrypted).not.toContain("at-1");
    expect(decryptSecret(account.refreshTokenEncrypted!)).toBe("rt-1");
    // The state is used up.
    await expect(finishTikTokConnection(db, g.actor, g.artist.id, { state, code: "c1" }, tiktok, "r", { now })).rejects.toMatchObject({ code: "social-connection-expired" });
  });

  it("says plainly when TikTok refuses or can't be reached", async () => {
    const g = await given();
    for (const [reason, code] of [["auth", "social-tiktok-connection-refused"], ["unavailable", "social-tiktok-unavailable"]] as const) {
      const tiktok = fakeTikTok({ exchangeCode: async () => { throw new SocialNetworkError(reason, "no"); } });
      const state = new URL(await startTikTokConnection(db, g.actor, g.artist.id, tiktok, "r", { now })).searchParams.get("state")!;
      await expect(finishTikTokConnection(db, g.actor, g.artist.id, { state, code: "c" }, tiktok, "r", { now })).rejects.toMatchObject({ code });
    }
    await expect(startTikTokConnection(db, g.actor, g.artist.id, null, "r", { now })).rejects.toMatchObject({ code: "social-tiktok-not-configured" });
  });
});

describe("the TikTok part of the Social post panel", () => {
  it("shows the account's creator info, and is never ticked for the poster", async () => {
    const g = await given();
    const panel = await socialPanelFor(db, g.actor, g.artist.id, "news", g.post.id, { now, again: true, tiktok: fakeTikTok() });
    expect(panel?.accounts).toEqual([expect.objectContaining({ network: "tiktok", name: "@theundertones, The Undertones", ticked: false, blocked: null })]);
    expect(panel?.tiktok).toEqual({ creator, video: false });
  });

  it("is blocked with TikTok's reason when the account can't post now, or the item has no image or video", async () => {
    const g = await given();
    const capped = fakeTikTok({ creatorInfo: async () => { throw new SocialNetworkError("refused", "TikTok: daily cap (spam_risk_too_many_posts)"); } });
    const panel = await socialPanelFor(db, g.actor, g.artist.id, "news", g.post.id, { now, tiktok: capped });
    expect(panel?.accounts[0].blocked).toMatch(/won't take a post from this account now: TikTok: daily cap/);
    expect(panel?.tiktok).toBeNull();
    const bare = await socialPanelFor(db, g.actor, g.artist.id, "news", g.post.id, { now, hasImage: false, tiktok: fakeTikTok() });
    expect(bare?.accounts[0].blocked).toMatch(/TikTok takes photos and videos/);
  });

  it("marks the account for connecting again when TikTok refuses its token", async () => {
    const g = await given();
    const refused = fakeTikTok({ creatorInfo: async () => { throw new SocialNetworkError("auth", "expired"); } });
    const panel = await socialPanelFor(db, g.actor, g.artist.id, "news", g.post.id, { now, tiktok: refused });
    expect(panel?.accounts[0].blocked).toMatch(/Connect it again/);
    const [account] = await db.select().from(socialAccounts);
    expect(account.needsReconnectSince).not.toBeNull();
  });

  it("isn't offered to Artist contributors, who can't ask for a TikTok post either", async () => {
    const g = await given();
    await db.insert(socialAccounts).values({ artistId: g.artist.id, network: "facebook", externalId: "fb", name: "The Undertones", accessTokenEncrypted: encryptSecret("pt") });
    const contributor = await givenStaff(db, { workspaceId: g.workspace.id, email: "band@mm.test" });
    await setContributorSettings(db, g.workspace.id, g.artist.id, { enabled: true, approval: true });
    await setStaffRoles(db, g.workspace.id, contributor.id, { [g.artist.id]: "contributor" });
    const actor = { id: contributor.id, workspaceId: g.workspace.id, isOwner: false };
    const offered = await socialRequestPanelFor(db, actor, g.artist.id, "news", g.post.id);
    expect(offered?.panel.accounts.map((a) => a.network)).toEqual(["facebook"]);
    expect(offered?.panel.tiktok).toBeNull();
  });
});

describe("posting to TikTok", () => {
  it("needs the poster to choose who can see it, and refuses private branded content", async () => {
    const g = await given();
    const deps = { publisher: recordingPublisher(), mailer, tiktok: fakeTikTok(), storage };
    const input = { contentType: "news" as const, itemId: g.post.id, networks: ["tiktok"], adminOrigin };
    await expect(sendSocialPost(db, g.actor, g.artist.id, input, deps, { now })).rejects.toMatchObject({ code: "social-tiktok-privacy-missing", field: "tiktokPrivacy" });
    await expect(sendSocialPost(db, g.actor, g.artist.id, { ...input, tiktok: { ...choices, brandedContent: true } }, deps, { now })).rejects.toMatchObject({ code: "social-tiktok-branded-private" });
  });

  it("sends the item's image as a photo post with the poster's choices, and no link", async () => {
    const g = await given();
    const publisher = recordingPublisher();
    const result = await sendSocialPost(db, g.actor, g.artist.id, { contentType: "news", itemId: g.post.id, networks: ["tiktok"], adminOrigin, tiktok: choices }, { publisher, mailer, tiktok: fakeTikTok(), storage }, { now });
    expect(result.sent).toEqual(["tiktok"]);
    expect(publisher.sent[0]).toMatchObject({ network: "tiktok", token: "at-1", link: null, tiktok: choices, video: null });
    expect(publisher.sent[0].imageUrl).toMatch(/\/_media\/[0-9a-f-]+\/social\.jpg$/);
  });

  it("refreshes a token that has run out before posting, and keeps the new pair", async () => {
    const g = await given({ tokenExpiresAt: new Date(now.getTime() - 1000) });
    const tiktok = fakeTikTok();
    const publisher = recordingPublisher();
    await sendSocialPost(db, g.actor, g.artist.id, { contentType: "news", itemId: g.post.id, networks: ["tiktok"], adminOrigin, tiktok: choices }, { publisher, mailer, tiktok, storage }, { now });
    expect(tiktok.refreshed).toEqual(["rt-1"]);
    expect(publisher.sent[0].token).toBe("at-2");
    const [account] = await db.select().from(socialAccounts);
    expect(decryptSecret(account.refreshTokenEncrypted!)).toBe("rt-2");
  });

  it("uses the token another request just refreshed, instead of asking the band to connect again", async () => {
    await given({ tokenExpiresAt: new Date(now.getTime() - 1000) });
    const [stale] = await db.select().from(socialAccounts);
    expect(await usableToken(db, stale, fakeTikTok(), { now })).toBe("at-2");
    // A second request read the account before the first stored its new pair; TikTok refuses the old refresh token.
    const refused = fakeTikTok({ refresh: async () => { throw new SocialNetworkError("auth", "invalid_grant"); } });
    expect(await usableToken(db, stale, refused, { now })).toBe("at-2");
    // Without anyone else's refresh, the refusal stands.
    const [current] = await db.select().from(socialAccounts);
    await expect(usableToken(db, { ...current, tokenExpiresAt: new Date(0) }, refused, { now })).rejects.toMatchObject({ reason: "auth" });
  });

  it("uploads a Video gallery's uploaded video, never allowing what the account switched off", async () => {
    const g = await given();
    const video = await givenPhoto(db, g.artist.id, { kind: "video" });
    await storage.put(mediaKeys.original(g.artist.id, video.id), new Uint8Array(2048));
    const [gallery] = await db
      .insert(videoGalleries)
      .values({ artistId: g.artist.id, slug: "live", title: "Live at the Ulster Hall", videos: [{ source: "upload", ref: video.id, title: "", description: "", date: "", captions: null }], date: "1979-12-10", publishedAt: new Date("2026-12-12T09:00:00Z") })
      .returning();
    const tiktok = fakeTikTok();
    const deps = { publisher: makeSocialPublisher(fetch, tiktok), mailer, tiktok, storage };
    const result = await sendSocialPost(db, g.actor, g.artist.id, { contentType: "video-gallery", itemId: gallery.id, networks: ["tiktok"], adminOrigin, tiktok: choices }, deps, { now });
    expect(result.sent).toEqual(["tiktok"]);
    // Comments are off in the account's app settings, so they stay off.
    expect(tiktok.videos).toEqual([{ contentType: "video/mp4", size: 2048, choices: { ...choices, allowComment: false } }]);
    const [target] = await db.select().from(socialPostTargets).where(eq(socialPostTargets.network, "tiktok"));
    expect(target).toMatchObject({ status: "sent", videoId: video.id, externalUrl: null });
  });

  it("fails the post, saying why, when TikTok no longer offers the privacy chosen", async () => {
    const g = await given();
    const tiktok = fakeTikTok({ creatorInfo: async () => ({ ...creator, privacyLevels: ["PUBLIC_TO_EVERYONE"] }) });
    const result = await sendSocialPost(db, g.actor, g.artist.id, { contentType: "news", itemId: g.post.id, networks: ["tiktok"], adminOrigin, tiktok: choices }, { publisher: makeSocialPublisher(fetch, tiktok), mailer, tiktok, storage }, { now });
    expect(result.failed).toEqual(["tiktok"]);
    const [target] = await db.select().from(socialPostTargets);
    expect(target.failure).toMatch(/no longer offers the privacy choice/);
    expect(tiktok.photos).toEqual([]);
  });
});
