import { and, asc, desc, eq, inArray, isNull, lte, sql } from "drizzle-orm";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { siteAddress } from "../admin/paths";
import { SOCIAL_NETWORKS_FIELD, socialTextField, TIKTOK_PRIVACY_FIELD } from "../admin/social-fields";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { analyticsSocialVisits, artists, media, sites, socialAccounts, socialPosts, socialPostTargets, staff, workspaces, type SocialNetwork, type TikTokChoices } from "../db/schema";
import type { Mailer } from "../email/mailer";
import { SOCIAL_JPEG } from "../media/media";
import { mediaKeys, mediaStorage, type MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import { platformDomain } from "../routing/platform-domain";
import { itemAddressOnSite } from "../sites/item-address";
import { mainSiteOf } from "../sites/main-site";
import { markTokenRefused, usableToken } from "./accounts";
import { socialPostingAvailable } from "./availability";
import { isPostableType, postableItem, type PostableItem, type PostableType } from "./compose";
import { SocialNetworkError } from "./network-error";
import { NEEDS_IMAGE, TEXT_LIMITS, type SocialPublisher } from "./publisher";
import { socialLink } from "../analytics/actions";
import { tiktokChoicesProblem, tiktokGateway, type CreatorInfo, type TikTokGateway } from "./tiktok";

/**
 * Social posts (CONTEXT.md: Social post): a live Content item sent to some
 * of the Artist's Social accounts, with text Staff may change per network,
 * linking to the item on the Artist's Main Site unless Staff pick another of
 * its Sites. Every post and what came of it on each network is kept as the
 * Artist's social log. Only for an Artist whose Main Site is on Plus.
 */

type Options = { now?: Date };

/** Order networks are shown and sent in. */
export const SOCIAL_NETWORK_ORDER: SocialNetwork[] = ["facebook", "instagram", "tiktok"];
const NETWORK_ORDER = SOCIAL_NETWORK_ORDER;
export const NETWORK_NAMES: Record<SocialNetwork, string> = { facebook: "Facebook", instagram: "Instagram", tiktok: "TikTok" };

/** Instagram captions can't hold a link anyone can click, so they point to the profile's link instead. */
export const LINK_IN_BIO = "Link in bio";

/** The text a network gets when Staff leave it as drafted: the item's title and a line about it (the link goes with the post). */
export function draftText(item: Pick<PostableItem, "title" | "about">) {
  return [item.title, item.about].filter((part) => part.trim()).join("\n\n");
}

/** What is sent to the network: the text, ending "Link in bio" on Instagram, cut to the network's limit. */
export function textForNetwork(network: SocialNetwork, text: string) {
  const ending = network === "instagram" ? `\n\n${LINK_IN_BIO}` : "";
  const room = TEXT_LIMITS[network] - ending.length;
  const body = text.trim();
  return (body.length > room ? `${body.slice(0, room - 1).trimEnd()}…` : body) + ending;
}

export type SocialPanelAccount = {
  network: SocialNetwork;
  name: string;
  /** Ticked on the publish screen. */
  ticked: boolean;
  /** Why it can't be ticked, for Staff; null when it can. */
  blocked: string | null;
  limit: number;
};

/** What TikTok's rules need on the panel: the account as TikTok says it is now, and whether a video goes (else a photo). */
export type TikTokPanel = { creator: CreatorInfo; video: boolean };

export type SocialPanel = {
  accounts: SocialPanelAccount[];
  sites: { id: string; name: string }[];
  mainSiteId: string | null;
  hasImage: boolean;
  /** Null when TikTok isn't connected or can't be posted to now (its account says why). */
  tiktok: TikTokPanel | null;
};

type PanelOptions = Options & { hasImage?: boolean; hasVideo?: boolean; again?: boolean; tiktok?: TikTokGateway | null };

/**
 * The Social post panel on a Content item's publish screen, or null when it
 * isn't offered: the Artist has no Plus Main Site, no Social account, or the
 * Staff member can't post for it. The Artist's default networks are ticked
 * for an item's first publish only (never published, not even scheduled), so
 * publishing changes doesn't post again.
 * `hasImage` is whether the item's Draft has an image (its live copy's, if not given).
 * `again` is for Post again on a live item: the defaults are ticked then too.
 * TikTok is never ticked for Staff: its rules want the poster to choose it,
 * with its own choices, each time; its creator info is read here, as they require.
 */
export async function socialPanelFor(db: Db, actor: Actor, artistId: string, contentType: PostableType, itemId: string, options: PanelOptions = {}): Promise<SocialPanel | null> {
  try {
    await requireOnArtist(db, actor, artistId, "manage-social");
  } catch (error) {
    if (error instanceof WorkspaceError) return null;
    throw error;
  }
  return socialPanelOf(db, artistId, contentType, itemId, options);
}

/** The panel, for a Staff member already checked: null when the Artist has no Plus Main Site or no Social account. */
export async function socialPanelOf(db: Db, artistId: string, contentType: PostableType, itemId: string, options: PanelOptions = {}): Promise<SocialPanel | null> {
  if (!(await socialPostingAvailable(db, artistId))) return null;
  const rows = await db.select().from(socialAccounts).where(eq(socialAccounts.artistId, artistId));
  if (rows.length === 0) return null;
  const [published, artistSites, main] = await Promise.all([
    postableItem(db, artistId, contentType, itemId, EVER),
    db.select({ id: sites.id, name: sites.name }).from(sites).where(eq(sites.artistId, artistId)).orderBy(sites.name),
    mainSiteOf(db, artistId),
  ]);
  const hasImage = options.hasImage ?? Boolean(published?.imageId);
  const hasVideo = options.hasVideo ?? Boolean(published?.videoId);
  const tiktokRow = rows.find((row) => row.network === "tiktok" && row.needsReconnectSince === null && (hasImage || hasVideo));
  const tiktok = tiktokRow ? await tiktokCreator(db, tiktokRow, options.tiktok === undefined ? tiktokGateway() : options.tiktok, options.now) : null;
  const accounts = rows
    .sort((a, b) => NETWORK_ORDER.indexOf(a.network) - NETWORK_ORDER.indexOf(b.network))
    .map((row): SocialPanelAccount => {
      const blocked =
        row.needsReconnectSince !== null
          ? "Connect it again on the Social accounts screen before posting."
          : row.network === "tiktok" && !hasImage && !hasVideo
            ? "TikTok takes photos and videos: add an image to this item (or upload a video to a Video gallery) to post there."
            : NEEDS_IMAGE[row.network] && !hasImage
              ? `${NETWORK_NAMES[row.network]} needs an image: add one to this item to post there.`
              : row.network === "tiktok" && tiktok && "problem" in tiktok
                ? tiktok.problem
                : null;
      const ticked = row.network !== "tiktok" && row.postByDefault && blocked === null && (options.again === true || !published);
      return { network: row.network, name: row.network === "tiktok" && tiktok && "creator" in tiktok ? `${row.name}, ${tiktok.creator.nickname}` : row.name, ticked, blocked, limit: TEXT_LIMITS[row.network] };
    });
  return { accounts, sites: artistSites, mainSiteId: main?.id ?? null, hasImage, tiktok: tiktok && "creator" in tiktok ? { creator: tiktok.creator, video: hasVideo } : null };
}

/** TikTok's creator info for the panel, or why TikTok can't be posted to now. A refused token marks the account for connecting again. */
async function tiktokCreator(db: Db, account: typeof socialAccounts.$inferSelect, gateway: TikTokGateway | null, now?: Date): Promise<{ creator: CreatorInfo } | { problem: string }> {
  if (!gateway) return { problem: "Posting to TikTok isn't switched on yet." };
  try {
    const token = await usableToken(db, account, gateway, { now });
    return { creator: await gateway.creatorInfo(token) };
  } catch (error) {
    if (!(error instanceof SocialNetworkError)) throw error;
    log.warn("social.tiktok_creator_failed", { artistId: account.artistId, reason: error.reason, detail: error.message });
    if (error.reason === "auth") {
      await markTokenRefused(db, account.artistId, "tiktok");
      return { problem: "Connect it again on the Social accounts screen before posting." };
    }
    return { problem: error.reason === "unavailable" ? "TikTok couldn't be reached. Try again in a few minutes." : `TikTok won't take a post from this account now: ${error.message}` };
  }
}

/** Set which of the Artist's Social accounts are ticked for a new Social post. */
export async function setDefaultNetworks(db: Db, actor: Actor, artistId: string, networks: string[]) {
  await requireOnArtist(db, actor, artistId, "manage-social");
  const rows = await db.select({ network: socialAccounts.network }).from(socialAccounts).where(eq(socialAccounts.artistId, artistId));
  for (const { network } of rows) {
    await db
      .update(socialAccounts)
      .set({ postByDefault: networks.includes(network) })
      .where(and(eq(socialAccounts.artistId, artistId), eq(socialAccounts.network, network)));
  }
  log.info("social.defaults_set", { artistId, networks: rows.map((r) => r.network).filter((n) => networks.includes(n)) });
}

export type SendInput = {
  contentType: PostableType;
  itemId: string;
  networks: string[];
  /** Text per network as Staff left it; a missing or empty one is drafted from the item. */
  texts?: Partial<Record<SocialNetwork, string>>;
  /** Another of the Artist's Sites to link to; the Main Site when not given. */
  siteId?: string | null;
  /** When to send it; now when not given or already past. An item that goes live later is posted when it does. */
  sendAt?: Date | null;
  /** The admin's own origin, which Site addresses are made from (same scheme and port). */
  adminOrigin: string;
  /** What the poster chose for TikTok, as its rules require; needed when TikTok is ticked. */
  tiktok?: TikTokChoices | null;
};

/** `tiktok` refreshes TikTok tokens (they last a day); `storage` reads uploaded videos for TikTok. */
export type SendDeps = { publisher: SocialPublisher; mailer: Mailer; tiktok?: TikTokGateway | null; storage?: MediaStorage };

export type SendResult = { postId: string; sendAt: Date; scheduled: boolean; sent: SocialNetwork[]; failed: SocialNetwork[] };

/**
 * Post a published Content item to the networks ticked, now or at a time to
 * come (UK time on screen), as often as Staff like (Post again). Sent now,
 * it goes before this returns; scheduled, the job route sends it
 * (sendDueSocialPosts). Either way it is in the Artist's social log.
 * `createdBy` is who set it up, when that isn't the actor (a contributor's
 * post sent on Approval): failure emails go to them.
 */
export async function sendSocialPost(db: Db, actor: Actor, artistId: string, input: SendInput, deps: SendDeps, options: Options & { createdBy?: string | null } = {}): Promise<SendResult> {
  await requireOnArtist(db, actor, artistId, "manage-social");
  if (!(await socialPostingAvailable(db, artistId))) throw new WorkspaceError("social-needs-plus");
  const now = options.now ?? new Date();
  const wantedAt = input.sendAt && input.sendAt > now ? input.sendAt : now;
  const goesLive = await goLiveOf(db, artistId, input.contentType, input.itemId);
  if (!goesLive) throw new WorkspaceError("social-item-not-live");
  const sendAt = goesLive > wantedAt ? goesLive : wantedAt;
  const item = await postableItem(db, artistId, input.contentType, input.itemId, sendAt);
  if (!item) throw new WorkspaceError("social-item-not-live");

  const wanted = NETWORK_ORDER.filter((n) => input.networks.includes(n));
  const accounts = wanted.length
    ? await db.select().from(socialAccounts).where(and(eq(socialAccounts.artistId, artistId), inArray(socialAccounts.network, wanted)))
    : [];
  const usable = accounts.filter((a) => a.needsReconnectSince === null).sort((a, b) => NETWORK_ORDER.indexOf(a.network) - NETWORK_ORDER.indexOf(b.network));
  if (usable.length === 0) throw new WorkspaceError("social-no-networks", SOCIAL_NETWORKS_FIELD);
  const toTikTok = usable.some((a) => a.network === "tiktok");
  const tiktokProblem = toTikTok ? tiktokChoicesProblem(input.tiktok ?? null, null) : null;
  if (tiktokProblem) throw new WorkspaceError(tiktokProblem, TIKTOK_PRIVACY_FIELD);

  const site = await linkSite(db, artistId, input.siteId ?? null);
  const link = site ? await itemAddressOnSite(db, site, item.address, input.adminOrigin) : null;
  const imageUrl = item.imageId && site ? `${siteAddress(input.adminOrigin, site.subdomain, platformDomain()).replace(/\/$/, "")}/_media/${item.imageId}/${SOCIAL_JPEG}` : null;
  const drafted = draftText(item);

  const postId = await db.transaction(async (tx) => {
    const [post] = await tx
      .insert(socialPosts)
      .values({ artistId, contentType: item.contentType, itemId: item.id, itemTitle: item.title, siteId: site?.id ?? null, link, sendAt, createdBy: options.createdBy === undefined ? actor.id : options.createdBy, createdAt: now })
      .returning({ id: socialPosts.id });
    await tx.insert(socialPostTargets).values(
      usable.map((account) => ({
        postId: post.id,
        network: account.network,
        text: textForNetwork(account.network, input.texts?.[account.network]?.trim() || drafted),
        imageId: item.imageId,
        imageUrl,
        ...(account.network === "tiktok" ? { videoId: item.videoId, tiktok: input.tiktok ?? null } : {}),
      })),
    );
    return post.id;
  });
  if (sendAt > now) {
    log.info("social.scheduled", { artistId, postId, contentType: item.contentType, sendAt: sendAt.toISOString(), networks: usable.map((a) => a.network) });
    return { postId, sendAt, scheduled: true, sent: [], failed: [] };
  }
  const delivered = await deliverSocialPost(db, postId, input.adminOrigin, deps, { now });
  return { postId, sendAt, scheduled: false, sent: delivered?.sent ?? [], failed: delivered?.failed ?? [] };
}

/** Far enough ahead that every published item is live by then, scheduled ones included. */
const EVER = new Date("9999-12-31T00:00:00Z");

/** When the item went or goes live, or null while it isn't published. */
export async function goLiveOf(db: Db, artistId: string, contentType: PostableType, itemId: string) {
  const item = await postableItem(db, artistId, contentType, itemId, EVER);
  return item ? item.liveFrom : null;
}

/**
 * Send one Social post's networks. Only the run that claims it sends it, so
 * two job runs at once never post twice. The item must still be live and
 * the Artist's Main Site still on Plus; otherwise its networks are
 * cancelled. A network that refuses doesn't stop the others; a refused token
 * marks the account for connecting again, and the Staff member who set the
 * post up gets an email naming what failed.
 */
async function deliverSocialPost(db: Db, postId: string, adminOrigin: string, deps: SendDeps, options: Options = {}) {
  const now = options.now ?? new Date();
  const [post] = await db
    .update(socialPosts)
    .set({ claimedAt: now })
    .where(and(eq(socialPosts.id, postId), isNull(socialPosts.claimedAt)))
    .returning();
  if (!post) return null;
  const waiting = await db
    .select()
    .from(socialPostTargets)
    .where(and(eq(socialPostTargets.postId, post.id), eq(socialPostTargets.status, "waiting")));
  const live = isPostableType(post.contentType) && (await postableItem(db, post.artistId, post.contentType, post.itemId, now));
  // The item's go-live time moved later since the post was set up: wait for it.
  const goesLive = !live && isPostableType(post.contentType) ? await goLiveOf(db, post.artistId, post.contentType, post.itemId) : null;
  if (goesLive && goesLive > now) {
    await db.update(socialPosts).set({ sendAt: goesLive, claimedAt: null }).where(eq(socialPosts.id, post.id));
    log.info("social.waits_for_item", { artistId: post.artistId, postId: post.id, sendAt: goesLive.toISOString() });
    return { sent: [], failed: [] };
  }
  const why = !live ? "The item was unpublished or deleted before the post went." : !(await socialPostingAvailable(db, post.artistId)) ? "The Artist's Main Site moved off the Plus Plan." : null;
  if (why) {
    await db.update(socialPostTargets).set({ status: "cancelled", failure: why }).where(and(eq(socialPostTargets.postId, post.id), eq(socialPostTargets.status, "waiting")));
    log.info("social.post_cancelled", { artistId: post.artistId, postId: post.id, reason: why });
    return { sent: [], failed: [] };
  }

  const accounts = await db.select().from(socialAccounts).where(eq(socialAccounts.artistId, post.artistId));
  const result: { sent: SocialNetwork[]; failed: SocialNetwork[] } = { sent: [], failed: [] };
  for (const target of waiting.sort((a, b) => NETWORK_ORDER.indexOf(a.network) - NETWORK_ORDER.indexOf(b.network))) {
    const where = and(eq(socialPostTargets.postId, post.id), eq(socialPostTargets.network, target.network));
    const account = accounts.find((a) => a.network === target.network);
    try {
      if (!account) throw new SocialNetworkError("refused", `${NETWORK_NAMES[target.network]} was disconnected before the post went.`);
      if (account.needsReconnectSince) throw new SocialNetworkError("refused", `${NETWORK_NAMES[target.network]} needs connecting again.`);
      if (NEEDS_IMAGE[target.network] && !target.imageUrl && !target.videoId) throw new SocialNetworkError("refused", `${NETWORK_NAMES[target.network]} needs an image, and this item has none.`);
      const token = await usableToken(db, account, deps.tiktok === undefined ? tiktokGateway() : deps.tiktok, { now });
      const sent = await deps.publisher.publish({
        network: target.network,
        externalId: account.externalId,
        token,
        text: target.text,
        // Marked so Site analytics counts visits from it per post and network (#190).
        link: target.network === "instagram" || target.network === "tiktok" || !post.link ? null : socialLink(post.link, target.network, post.id),
        imageUrl: target.imageUrl,
        tiktok: target.tiktok,
        video: target.videoId ? await uploadedVideo(db, post.artistId, target.videoId, deps.storage ?? mediaStorage()) : null,
      });
      await db.update(socialPostTargets).set({ status: "sent", externalUrl: sent.url, sentAt: new Date() }).where(where);
      result.sent.push(target.network);
    } catch (error) {
      // Anything else that goes wrong fails this network only, so a claimed post never sits as scheduled for good.
      if (!(error instanceof SocialNetworkError)) log.error("social.post_crashed", { artistId: post.artistId, postId: post.id, network: target.network, error });
      const refusal = error instanceof SocialNetworkError ? error : new SocialNetworkError("unavailable", "Something went wrong on our side. Try posting it again.");
      if (refusal.reason === "auth") await markTokenRefused(db, post.artistId, target.network);
      await db.update(socialPostTargets).set({ status: "failed", failure: refusal.message }).where(where);
      result.failed.push(target.network);
      log.warn("social.post_failed", { artistId: post.artistId, postId: post.id, network: target.network, reason: refusal.reason, detail: refusal.message });
    }
  }
  log.info("social.posted", { artistId: post.artistId, postId: post.id, contentType: post.contentType, sent: result.sent, failed: result.failed });
  if (result.failed.length && post.createdBy) await emailFailure(db, post.createdBy, post.artistId, post.itemTitle, result.failed, adminOrigin, deps.mailer);
  return result;
}

/**
 * The job: send every Social post whose time has come, once each, oldest
 * first, at most `limit` a run (the rest wait for the next). `adminOrigin`
 * is the job route's own, for links in failure emails.
 */
export async function sendDueSocialPosts(db: Db, adminOrigin: string, deps: SendDeps, options: Options & { limit?: number } = {}) {
  const now = options.now ?? new Date();
  const due = await db
    .select({ id: socialPosts.id })
    .from(socialPosts)
    .where(and(isNull(socialPosts.claimedAt), lte(socialPosts.sendAt, now)))
    .orderBy(asc(socialPosts.sendAt))
    .limit(options.limit ?? 50);
  let sent = 0;
  let failed = 0;
  for (const { id } of due) {
    try {
      const result = await deliverSocialPost(db, id, adminOrigin, deps, { now });
      sent += result?.sent.length ?? 0;
      failed += result?.failed.length ?? 0;
    } catch (error) {
      log.error("social.delivery_crashed", { postId: id, error });
    }
  }
  log.info("social.due_sent", { posts: due.length, sent, failed });
  return { posts: due.length, sent, failed };
}

/** An uploaded video's bytes, for a network that takes the file itself (TikTok). */
async function uploadedVideo(db: Db, artistId: string, mediaId: string, storage: MediaStorage) {
  const [row] = await db.select({ contentType: media.contentType }).from(media).where(and(eq(media.id, mediaId), eq(media.artistId, artistId), eq(media.kind, "video")));
  const bytes = row ? await storage.get(mediaKeys.original(artistId, mediaId)) : null;
  if (!row || !bytes) throw new SocialNetworkError("refused", "The item's video was deleted before the post went.");
  return { bytes, contentType: row.contentType };
}

/** The Site a post links to: the one Staff picked, if it is the Artist's, otherwise the Main Site. */
async function linkSite(db: Db, artistId: string, siteId: string | null) {
  if (siteId) {
    const [picked] = isUuid(siteId) ? await db.select().from(sites).where(and(eq(sites.id, siteId), eq(sites.artistId, artistId))) : [];
    if (!picked) throw new WorkspaceError("site-not-found", "socialSite");
    return picked;
  }
  return mainSiteOf(db, artistId);
}

async function emailFailure(db: Db, staffId: string, artistId: string, itemTitle: string, failed: SocialNetwork[], adminOrigin: string, mailer: Mailer) {
  const [[sender], [artist]] = await Promise.all([
    db.select({ email: staff.email }).from(staff).where(eq(staff.id, staffId)),
    db.select({ name: artists.name, workspaceSlug: workspaces.slug }).from(artists).innerJoin(workspaces, eq(artists.workspaceId, workspaces.id)).where(eq(artists.id, artistId)),
  ]);
  if (!sender || !artist) return;
  const link = `${adminOrigin.replace(/\/$/, "")}/${artist.workspaceSlug}/artists/${artistId}/social#social-log`;
  await mailer.send({ kind: "social-post-failed", to: sender.email, artistName: artist.name, itemTitle, networks: failed.map((n) => NETWORK_NAMES[n]), link });
}

/** A Social post still to go, to change or cancel. */
async function scheduledPost(db: Db, actor: Actor, artistId: string, postId: string) {
  await requireOnArtist(db, actor, artistId, "manage-social");
  const [post] = isUuid(postId) ? await db.select().from(socialPosts).where(and(eq(socialPosts.id, postId), eq(socialPosts.artistId, artistId))) : [];
  if (!post) throw new WorkspaceError("social-post-not-found");
  if (post.claimedAt) throw new WorkspaceError("social-post-gone");
  return post;
}

/** A scheduled Social post's screen: when it goes and the text for each network. */
export async function scheduledSocialPost(db: Db, actor: Actor, artistId: string, postId: string) {
  const post = await scheduledPost(db, actor, artistId, postId);
  const targets = await db.select().from(socialPostTargets).where(and(eq(socialPostTargets.postId, post.id), eq(socialPostTargets.status, "waiting")));
  return {
    id: post.id,
    itemTitle: post.itemTitle,
    link: post.link,
    sendAt: post.sendAt,
    targets: targets.sort((a, b) => NETWORK_ORDER.indexOf(a.network) - NETWORK_ORDER.indexOf(b.network)).map((t) => ({ network: t.network, text: t.text, limit: TEXT_LIMITS[t.network] })),
  };
}

/** Change a scheduled Social post's time and texts before it goes. The item must be live by the new time. */
export async function changeScheduledSocialPost(db: Db, actor: Actor, artistId: string, postId: string, input: { sendAt: Date; texts: Partial<Record<SocialNetwork, string>> }, options: Options = {}) {
  const post = await scheduledPost(db, actor, artistId, postId);
  const now = options.now ?? new Date();
  if (input.sendAt <= now) throw new WorkspaceError("social-send-at-past", "sendAt");
  if (!isPostableType(post.contentType) || !(await postableItem(db, artistId, post.contentType, post.itemId, input.sendAt))) throw new WorkspaceError("social-item-not-live-then", "sendAt");
  await db.transaction(async (tx) => {
    const [still] = await tx.update(socialPosts).set({ sendAt: input.sendAt }).where(and(eq(socialPosts.id, post.id), isNull(socialPosts.claimedAt))).returning({ id: socialPosts.id });
    if (!still) throw new WorkspaceError("social-post-gone");
    for (const [network, text] of Object.entries(input.texts) as [SocialNetwork, string][]) {
      if (!text.trim()) throw new WorkspaceError("social-text-empty", socialTextField(network));
      await tx
        .update(socialPostTargets)
        .set({ text: textForNetwork(network, network === "instagram" ? withoutLinkInBio(text) : text) })
        .where(and(eq(socialPostTargets.postId, post.id), eq(socialPostTargets.network, network), eq(socialPostTargets.status, "waiting")));
    }
  });
  log.info("social.schedule_changed", { artistId, postId: post.id, sendAt: input.sendAt.toISOString() });
}

/** Instagram text as stored ends "Link in bio"; take it off before adding it again. */
function withoutLinkInBio(text: string) {
  const trimmed = text.trimEnd();
  return trimmed.endsWith(LINK_IN_BIO) ? trimmed.slice(0, -LINK_IN_BIO.length) : trimmed;
}

/** Cancel a scheduled Social post before it goes; it stays in the social log as cancelled. */
export async function cancelScheduledSocialPost(db: Db, actor: Actor, artistId: string, postId: string, options: Options = {}) {
  const post = await scheduledPost(db, actor, artistId, postId);
  const now = options.now ?? new Date();
  const [claimed] = await db.update(socialPosts).set({ claimedAt: now }).where(and(eq(socialPosts.id, post.id), isNull(socialPosts.claimedAt))).returning({ id: socialPosts.id });
  if (!claimed) throw new WorkspaceError("social-post-gone");
  await db.update(socialPostTargets).set({ status: "cancelled", failure: null }).where(and(eq(socialPostTargets.postId, post.id), eq(socialPostTargets.status, "waiting")));
  log.info("social.cancelled", { artistId, postId: post.id });
}

export type SocialLogEntry = {
  id: string;
  contentType: string;
  itemTitle: string;
  link: string | null;
  sendAt: Date;
  /** Still to go: it can be changed or cancelled. */
  scheduled: boolean;
  sentBy: string | null;
  /** `visits`: how many visits the post's link brought to the Site from that network (Site analytics, #190). */
  targets: { network: SocialNetwork; status: string; externalUrl: string | null; failure: string | null; visits: number }[];
};

/** The Artist's social log: its latest Social posts, newest first, with what came of each on each network. */
export async function socialLogFor(db: Db, actor: Actor, artistId: string, limit = 50): Promise<SocialLogEntry[]> {
  await requireOnArtist(db, actor, artistId, "manage-social");
  const posts = await db
    .select({ id: socialPosts.id, contentType: socialPosts.contentType, itemTitle: socialPosts.itemTitle, link: socialPosts.link, sendAt: socialPosts.sendAt, claimedAt: socialPosts.claimedAt, sentBy: staff.name })
    .from(socialPosts)
    .leftJoin(staff, eq(socialPosts.createdBy, staff.id))
    .where(eq(socialPosts.artistId, artistId))
    .orderBy(desc(socialPosts.sendAt), desc(socialPosts.createdAt))
    .limit(limit);
  if (posts.length === 0) return [];
  const ids = posts.map((p) => p.id);
  const [targets, visits] = await Promise.all([
    db.select().from(socialPostTargets).where(inArray(socialPostTargets.postId, ids)),
    db
      .select({ postId: analyticsSocialVisits.postId, network: analyticsSocialVisits.network, visits: sql<number>`sum(${analyticsSocialVisits.visits})::int` })
      .from(analyticsSocialVisits)
      .where(inArray(analyticsSocialVisits.postId, ids))
      .groupBy(analyticsSocialVisits.postId, analyticsSocialVisits.network),
  ]);
  return posts.map(({ claimedAt, ...post }) => ({
    ...post,
    scheduled: claimedAt === null,
    targets: targets
      .filter((t) => t.postId === post.id)
      .sort((a, b) => NETWORK_ORDER.indexOf(a.network) - NETWORK_ORDER.indexOf(b.network))
      .map((t) => ({
        network: t.network,
        status: t.status,
        externalUrl: t.externalUrl,
        failure: t.failure,
        visits: visits.find((v) => v.postId === post.id && v.network === t.network)?.visits ?? 0,
      })),
  }));
}
