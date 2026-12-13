import { createHash, randomBytes } from "node:crypto";
import { and, eq, lt } from "drizzle-orm";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { artists, socialAccounts, socialConnections, workspaces, type SocialNetwork } from "../db/schema";
import { log } from "../observability/log";
import { decryptSecret, encryptSecret } from "../security/secrets";
import { socialPostingAvailable } from "./availability";
import { MetaError, type MetaGateway, type MetaPage } from "./meta";

/**
 * An Artist's Social accounts (CONTEXT.md: Social account): owners and the
 * Artist's Editors connect its Facebook Page and Instagram professional
 * account through Meta's own sign-in, so nobody at Band CMS sees the band's
 * passwords. Tokens are stored encrypted and never logged. Band CMS never
 * connects to X. Only for an Artist whose Main Site is on Plus.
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
  let pages: MetaPage[];
  try {
    pages = await gateway.pagesFor({ code: input.code, redirectUri });
  } catch (error) {
    if (!(error instanceof MetaError)) throw error;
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
