import { createHash, randomBytes } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { artists, socialAccounts, socialConnections, workspaces, type SocialNetwork } from "../db/schema";
import { log } from "../observability/log";
import { decryptSecret, encryptSecret } from "../security/secrets";
import { socialPostingAvailable } from "./availability";
import { type MetaGateway, type MetaPage } from "./meta";
import type { TikTokGateway } from "./tiktok";
import { SocialNetworkError } from "./network-error";

/**
 * An Artist's Social accounts (CONTEXT.md: Social account): owners and the
 * Artist's Editors connect its Facebook Page and Instagram professional
 * account through Meta's own sign-in, and its TikTok account through TikTok's, so nobody at Band CMS sees the band's
 * passwords. Tokens are stored encrypted and never logged. Band CMS never
 * connects to X. Only for an Artist whose Main Site is on Plus.
 *
 * TikTok connects the same way through TikTok's own sign-in (Login Kit),
 * at /_social/tiktok/callback, with no account to pick afterwards.
 *
 * Connecting: Connect makes a state (only its hash is kept) and sends Staff
 * to Meta; Meta sends them back to /_social/meta/callback, which passes the
 * code to the Workspace's own screen; that collects the Pages the person
 * manages (kept encrypted for an hour) and Staff pick the Artist's.
 */

type Options = { now?: Date };

/** How long a connection may take, from pressing Connect to picking the Page. */
const CONNECTION_MINUTES = 60;

const hashState = (state: string) => createHash("sha256").update(state).digest("hex");

export type SocialAccountSummary = { network: SocialNetwork; name: string; needsReconnect: boolean; connectedAt: Date; postByDefault: boolean };

/** The Artist's Social accounts screen: whether social posting is available, and what is connected (never tokens). */
export async function socialAccountsForStaff(db: Db, actor: Actor, artistId: string) {
  await requireOnArtist(db, actor, artistId, "manage-social");
  const [[artist], rows, available] = await Promise.all([
    db.select({ id: artists.id, name: artists.name }).from(artists).where(eq(artists.id, artistId)),
    db.select().from(socialAccounts).where(eq(socialAccounts.artistId, artistId)),
    socialPostingAvailable(db, artistId),
  ]);
  const accounts: SocialAccountSummary[] = rows.map((row) => ({ network: row.network, name: row.name, needsReconnect: row.needsReconnectSince !== null, connectedAt: row.connectedAt, postByDefault: row.postByDefault }));
  return { artist, available, accounts };
}

async function requireAvailable(db: Db, artistId: string) {
  if (!(await socialPostingAvailable(db, artistId))) throw new WorkspaceError("social-needs-plus");
}

/** Start connecting the Artist's Facebook Page and Instagram account: where to send Staff on Meta. */
export async function startMetaConnection(db: Db, actor: Actor, artistId: string, gateway: MetaGateway | null, redirectUri: string, options: Options = {}) {
  await requireOnArtist(db, actor, artistId, "manage-social");
  if (!gateway) throw new WorkspaceError("social-not-configured");
  await requireAvailable(db, artistId);
  const now = options.now ?? new Date();
  const state = randomBytes(32).toString("base64url");
  await db.delete(socialConnections).where(lt(socialConnections.expiresAt, now));
  await db.insert(socialConnections).values({
    stateHash: hashState(state),
    artistId,
    staffId: actor.id,
    provider: "meta",
    expiresAt: new Date(now.getTime() + CONNECTION_MINUTES * 60 * 1000),
  });
  log.info("social.connect_started", { artistId, provider: "meta" });
  return gateway.authorizeUrl({ state, redirectUri });
}

/** Where Meta's callback sends Staff on: their Workspace's address for the connection, or null for a state we don't know. */
export async function connectionDestination(db: Pick<Db, "select">, state: string, options: Options = {}) {
  const now = options.now ?? new Date();
  const [row] = await db
    .select({ artistId: socialConnections.artistId, workspaceSlug: workspaces.slug, expiresAt: socialConnections.expiresAt })
    .from(socialConnections)
    .innerJoin(artists, eq(socialConnections.artistId, artists.id))
    .innerJoin(workspaces, eq(artists.workspaceId, workspaces.id))
    .where(eq(socialConnections.stateHash, hashState(state)));
  return row && row.expiresAt > now ? { workspaceSlug: row.workspaceSlug, artistId: row.artistId } : null;
}

/** This Staff member's connection for this Artist, still in time, or a refusal. */
async function connectionFor(db: Pick<Db, "select">, actor: Actor, artistId: string, state: string, now: Date) {
  const [row] = await db.select().from(socialConnections).where(eq(socialConnections.stateHash, hashState(state)));
  if (!row || row.artistId !== artistId || row.staffId !== actor.id || row.expiresAt <= now) throw new WorkspaceError("social-connection-expired");
  return row;
}

/** Back from Meta: collect the Pages the person manages, kept encrypted until Staff pick one. */
export async function receiveMetaPages(db: Db, actor: Actor, artistId: string, input: { state: string; code: string }, gateway: MetaGateway | null, redirectUri: string, options: Options = {}) {
  await requireOnArtist(db, actor, artistId, "manage-social");
  if (!gateway) throw new WorkspaceError("social-not-configured");
  const now = options.now ?? new Date();
  const connection = await connectionFor(db, actor, artistId, input.state, now);
  if (connection.provider !== "meta") throw new WorkspaceError("social-connection-expired");
  let pages: MetaPage[];
  try {
    pages = await gateway.pagesFor({ code: input.code, redirectUri });
  } catch (error) {
    if (!(error instanceof SocialNetworkError)) throw error;
    log.warn("social.connect_failed", { artistId, provider: "meta", reason: error.reason, detail: error.message });
    throw new WorkspaceError(error.reason === "unavailable" ? "social-service-unavailable" : "social-connection-refused");
  }
  await db.update(socialConnections).set({ offeredEncrypted: encryptSecret(JSON.stringify(pages)) }).where(eq(socialConnections.stateHash, connection.stateHash));
  log.info("social.pages_received", { artistId, pages: pages.length });
  return pages.length;
}

async function offered(db: Pick<Db, "select">, actor: Actor, artistId: string, state: string, now: Date): Promise<MetaPage[]> {
  const connection = await connectionFor(db, actor, artistId, state, now);
  const plain = connection.offeredEncrypted ? decryptSecret(connection.offeredEncrypted) : null;
  if (plain === null) throw new WorkspaceError("social-connection-expired");
  return JSON.parse(plain) as MetaPage[];
}

/** The Pages to pick from, without their tokens. */
export async function offeredMetaPages(db: Db, actor: Actor, artistId: string, state: string, options: Options = {}) {
  await requireOnArtist(db, actor, artistId, "manage-social");
  const pages = await offered(db, actor, artistId, state, options.now ?? new Date());
  return pages.map((page) => ({ id: page.id, name: page.name, instagram: page.instagram?.username ?? null }));
}

async function saveAccount(db: Pick<Db, "insert">, values: typeof socialAccounts.$inferInsert) {
  const { artistId, network, ...rest } = values;
  await db
    .insert(socialAccounts)
    .values(values)
    .onConflictDoUpdate({ target: [socialAccounts.artistId, socialAccounts.network], set: { ...rest, needsReconnectSince: null } });
  void artistId;
  void network;
}

/**
 * Staff picked the Artist's Page: it becomes the Artist's Facebook account,
 * and the Instagram account linked to it (if any) its Instagram account,
 * both posting with the Page's token. Replaces earlier connections.
 */
export async function chooseMetaPage(db: Db, actor: Actor, artistId: string, input: { state: string; pageId: string }, options: Options = {}) {
  await requireOnArtist(db, actor, artistId, "manage-social");
  await requireAvailable(db, artistId);
  const now = options.now ?? new Date();
  const page = (await offered(db, actor, artistId, input.state, now)).find((p) => p.id === input.pageId);
  if (!page) throw new WorkspaceError("social-page-missing", "page");
  const token = encryptSecret(page.accessToken);
  await db.transaction(async (tx) => {
    await saveAccount(tx, { artistId, network: "facebook", externalId: page.id, name: page.name, accessTokenEncrypted: token, tokenExpiresAt: null, connectedBy: actor.id, connectedAt: now });
    if (page.instagram) {
      await saveAccount(tx, { artistId, network: "instagram", externalId: page.instagram.id, name: `@${page.instagram.username}`, accessTokenEncrypted: token, tokenExpiresAt: null, connectedBy: actor.id, connectedAt: now });
    } else {
      // A Page with no Instagram account linked any more: the old Instagram connection can't post.
      await tx.delete(socialAccounts).where(and(eq(socialAccounts.artistId, artistId), eq(socialAccounts.network, "instagram")));
    }
    await tx.delete(socialConnections).where(eq(socialConnections.stateHash, hashState(input.state)));
  });
  log.info("social.connected", { artistId, networks: page.instagram ? ["facebook", "instagram"] : ["facebook"] });
  return { instagram: page.instagram !== null };
}

/** Start connecting the Artist's TikTok account: where to send Staff on TikTok. */
export async function startTikTokConnection(db: Db, actor: Actor, artistId: string, gateway: TikTokGateway | null, redirectUri: string, options: Options = {}) {
  await requireOnArtist(db, actor, artistId, "manage-social");
  if (!gateway) throw new WorkspaceError("social-tiktok-not-configured");
  await requireAvailable(db, artistId);
  const now = options.now ?? new Date();
  const state = randomBytes(32).toString("base64url");
  await db.delete(socialConnections).where(lt(socialConnections.expiresAt, now));
  await db.insert(socialConnections).values({ stateHash: hashState(state), artistId, staffId: actor.id, provider: "tiktok", expiresAt: new Date(now.getTime() + CONNECTION_MINUTES * 60 * 1000) });
  log.info("social.connect_started", { artistId, provider: "tiktok" });
  return gateway.authorizeUrl({ state, redirectUri });
}

/**
 * Back from TikTok: the account the person signed in with becomes the
 * Artist's TikTok account (one account per sign-in, so nothing to pick),
 * replacing an earlier one.
 */
export async function finishTikTokConnection(db: Db, actor: Actor, artistId: string, input: { state: string; code: string }, gateway: TikTokGateway | null, redirectUri: string, options: Options = {}) {
  await requireOnArtist(db, actor, artistId, "manage-social");
  if (!gateway) throw new WorkspaceError("social-tiktok-not-configured");
  await requireAvailable(db, artistId);
  const now = options.now ?? new Date();
  const connection = await connectionFor(db, actor, artistId, input.state, now);
  if (connection.provider !== "tiktok") throw new WorkspaceError("social-connection-expired");
  let name: string;
  let tokens: Awaited<ReturnType<TikTokGateway["exchangeCode"]>>;
  try {
    tokens = await gateway.exchangeCode({ code: input.code, redirectUri });
    const creator = await gateway.creatorInfo(tokens.accessToken);
    name = `@${creator.username}`;
  } catch (error) {
    if (!(error instanceof SocialNetworkError)) throw error;
    log.warn("social.connect_failed", { artistId, provider: "tiktok", reason: error.reason, detail: error.message });
    throw new WorkspaceError(error.reason === "unavailable" ? "social-tiktok-unavailable" : "social-tiktok-connection-refused");
  }
  await db.transaction(async (tx) => {
    await saveAccount(tx, {
      artistId,
      network: "tiktok",
      externalId: tokens.openId,
      name,
      accessTokenEncrypted: encryptSecret(tokens.accessToken),
      refreshTokenEncrypted: encryptSecret(tokens.refreshToken),
      tokenExpiresAt: tokens.expiresAt,
      connectedBy: actor.id,
      connectedAt: now,
    });
    await tx.delete(socialConnections).where(eq(socialConnections.stateHash, connection.stateHash));
  });
  log.info("social.connected", { artistId, networks: ["tiktok"] });
}

/** Refresh a TikTok token this long before it runs out, so a post never goes with one about to stop. */
const REFRESH_AHEAD_MS = 5 * 60 * 1000;

/**
 * The account's access token, ready to use: a TikTok token that has run out
 * (they last a day) is refreshed first and the new pair stored. Throws
 * SocialNetworkError `auth` when it can't be read or refreshed, so the
 * account is marked for connecting again by the caller.
 */
export async function usableToken(db: Pick<Db, "update" | "select">, account: typeof socialAccounts.$inferSelect, tiktok: TikTokGateway | null, options: Options = {}) {
  const now = options.now ?? new Date();
  const token = decryptSecret(account.accessTokenEncrypted);
  if (token === null) throw new SocialNetworkError("auth", "The stored token can't be read");
  if (account.network !== "tiktok" || !account.tokenExpiresAt || account.tokenExpiresAt.getTime() - REFRESH_AHEAD_MS > now.getTime()) return token;
  const refreshToken = account.refreshTokenEncrypted ? decryptSecret(account.refreshTokenEncrypted) : null;
  if (refreshToken === null) throw new SocialNetworkError("auth", "TikTok needs connecting again");
  if (!tiktok) throw new SocialNetworkError("unavailable", "Posting to TikTok isn't switched on");
  // Two requests may refresh at once (a screen showing the post panel and the job): TikTok may then
  // refuse the second refresh token, and only one may store its pair. The loser uses the winner's.
  const stored = and(eq(socialAccounts.artistId, account.artistId), eq(socialAccounts.network, "tiktok"), eq(socialAccounts.refreshTokenEncrypted, account.refreshTokenEncrypted!));
  let fresh: Awaited<ReturnType<TikTokGateway["refresh"]>>;
  try {
    fresh = await tiktok.refresh(refreshToken);
  } catch (error) {
    const winner = error instanceof SocialNetworkError && error.reason === "auth" ? await refreshedMeanwhile(db, account) : null;
    if (winner) return winner;
    throw error;
  }
  const [saved] = await db
    .update(socialAccounts)
    .set({ accessTokenEncrypted: encryptSecret(fresh.accessToken), refreshTokenEncrypted: encryptSecret(fresh.refreshToken), tokenExpiresAt: fresh.expiresAt })
    .where(stored)
    .returning({ artistId: socialAccounts.artistId });
  if (!saved) return (await refreshedMeanwhile(db, account)) ?? fresh.accessToken;
  log.info("social.token_refreshed", { artistId: account.artistId, network: "tiktok" });
  return fresh.accessToken;
}

/** The access token another request stored after refreshing this account's, or null when nobody did. */
async function refreshedMeanwhile(db: Pick<Db, "select">, account: typeof socialAccounts.$inferSelect) {
  const [current] = await db
    .select({ access: socialAccounts.accessTokenEncrypted, refresh: socialAccounts.refreshTokenEncrypted })
    .from(socialAccounts)
    .where(and(eq(socialAccounts.artistId, account.artistId), eq(socialAccounts.network, "tiktok")));
  return current && current.refresh !== account.refreshTokenEncrypted ? decryptSecret(current.access) : null;
}

/** Forget one of the Artist's Social accounts and its token. Facebook and Instagram go together, as one Meta connection. */
export async function disconnectSocialAccount(db: Db, actor: Actor, artistId: string, network: string) {
  await requireOnArtist(db, actor, artistId, "manage-social");
  const networks: SocialNetwork[] = network === "facebook" || network === "instagram" ? ["facebook", "instagram"] : network === "tiktok" ? ["tiktok"] : [];
  if (networks.length === 0) throw new WorkspaceError("social-network-unknown");
  for (const n of networks) await db.delete(socialAccounts).where(and(eq(socialAccounts.artistId, artistId), eq(socialAccounts.network, n)));
  log.info("social.disconnected", { artistId, networks });
}

/**
 * A refused token from a network: TikTok's is its own, but Facebook and
 * Instagram share one Meta token, so both need connecting again.
 */
export async function markTokenRefused(db: Db, artistId: string, network: SocialNetwork) {
  const networks: SocialNetwork[] = network === "tiktok" ? ["tiktok"] : ["facebook", "instagram"];
  for (const n of networks) await markNeedsReconnect(db, artistId, n);
}

/** The network refused the account's token: Staff see Reconnect until they connect again. */
export async function markNeedsReconnect(db: Db, artistId: string, network: SocialNetwork, options: Options = {}) {
  await db
    .update(socialAccounts)
    .set({ needsReconnectSince: options.now ?? new Date() })
    .where(and(eq(socialAccounts.artistId, artistId), eq(socialAccounts.network, network)));
  log.warn("social.needs_reconnect", { artistId, network });
}
