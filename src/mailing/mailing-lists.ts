import { createHash } from "node:crypto";
import { and, eq, gt, lt, sql } from "drizzle-orm";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { artists, mailingListProvider, mailingLists, mailingSignUpAttempts, type MailingListProvider } from "../db/schema";
import { isEmailAddress } from "../fans/fan-sign-in";
import { log } from "../observability/log";
import { decryptSecret, encryptSecret } from "../security/secrets";
import { PROVIDERS, ProviderError, type Fetch, type MailingList } from "./providers";
import { countAction } from "../analytics/count-action";

/**
 * An Artist's mailing list: Staff connect the Artist's Mailchimp or Kit
 * account with its API key and pick the list (a Mailchimp audience, a Kit
 * form) that mailing list sign-up Components send visitors to. Logs never
 * hold the key or a visitor's address.
 */

type Options = { fetch?: Fetch; now?: Date };

/** Sign-ups one address may make to one Artist's list in an hour. */
export const SIGN_UPS_PER_ADDRESS_PER_HOUR = 3;

/** Count a sign-up attempt for this address, by its hash only; false once it has had its share this hour. */
async function takeAttempt(db: Db, artistId: string, email: string, now: Date) {
  const emailHash = createHash("sha256").update(email.toLowerCase()).digest("hex");
  const since = new Date(now.getTime() - 60 * 60 * 1000);
  return db.transaction(async (tx) => {
    // One at a time per address, so parallel posts can't all slip under the limit.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`mailing:${artistId}:${emailHash}`}))`);
    await tx.delete(mailingSignUpAttempts).where(lt(mailingSignUpAttempts.createdAt, new Date(now.getTime() - 24 * 60 * 60 * 1000)));
    const [{ count }] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(mailingSignUpAttempts)
      .where(and(eq(mailingSignUpAttempts.artistId, artistId), eq(mailingSignUpAttempts.emailHash, emailHash), gt(mailingSignUpAttempts.createdAt, since)));
    if (count >= SIGN_UPS_PER_ADDRESS_PER_HOUR) return false;
    await tx.insert(mailingSignUpAttempts).values({ artistId, emailHash, createdAt: now });
    return true;
  });
}
const fetcherOf = (options: Options) => options.fetch ?? fetch;

/** What a visitor's sign-up came to, as the Component tells them. */
export const SIGN_UP_OUTCOMES = ["sent", "invalid", "refused", "unsubscribed", "unavailable", "limited"] as const;
export type SignUpOutcome = (typeof SIGN_UP_OUTCOMES)[number];

export type MailingConnection = { provider: MailingListProvider; listId: string | null; listName: string | null };

async function connectionRow(db: Pick<Db, "select">, artistId: string) {
  const [row] = await db.select().from(mailingLists).where(eq(mailingLists.artistId, artistId));
  return row ?? null;
}

function keyOf(row: { artistId: string; provider: MailingListProvider; apiKeyEncrypted: string }) {
  const key = decryptSecret(row.apiKeyEncrypted);
  if (key === null) {
    // Saved under another SECRETS_KEY: the connection must be made again.
    log.error("mailing_list.key_unreadable", new Error("API key could not be decrypted"), { artistId: row.artistId, provider: row.provider });
    throw new WorkspaceError("mailing-key-invalid");
  }
  return key;
}

async function listsOrRefusal(provider: MailingListProvider, key: string, fetcher: Fetch, artistId: string) {
  try {
    return await PROVIDERS[provider].lists(key, fetcher);
  } catch (error) {
    if (!(error instanceof ProviderError)) throw error;
    log.warn("mailing_list.lists_failed", { artistId, provider, reason: error.reason, status: error.status, detail: error.message });
    throw new WorkspaceError(error.reason === "key-invalid" ? "mailing-key-invalid" : "mailing-service-unavailable");
  }
}

/** The Artist's connection for its Staff screen, and the lists they can pick from (null when there is no connection). */
export async function mailingListForStaff(db: Db, actor: Actor, artistId: string, options: Options = {}) {
  await requireOnArtist(db, actor, artistId, "manage-mailing-list");
  const [[artist], row] = await Promise.all([db.select({ id: artists.id, name: artists.name }).from(artists).where(eq(artists.id, artistId)), connectionRow(db, artistId)]);
  if (!row) return { artist, connection: null, lists: null, listsError: null };
  const connection: MailingConnection = { provider: row.provider, listId: row.listId, listName: row.listName };
  try {
    return { artist, connection, lists: await listsOrRefusal(row.provider, keyOf(row), fetcherOf(options), artistId), listsError: null };
  } catch (error) {
    if (!(error instanceof WorkspaceError)) throw error;
    return { artist, connection, lists: [] as MailingList[], listsError: error.code };
  }
}

/** Connect the Artist's account with a pasted API key, which must work. Replaces any earlier connection; the list is picked next. */
export async function connectMailingList(db: Db, actor: Actor, artistId: string, form: FormData, options: Options = {}) {
  await requireOnArtist(db, actor, artistId, "manage-mailing-list");
  const provider = mailingListProvider.enumValues.find((value) => value === form.get("provider"));
  if (!provider) throw new WorkspaceError("mailing-provider-invalid", "provider");
  const key = String(form.get("apiKey") ?? "").trim();
  if (!PROVIDERS[provider].keyLooksRight(key)) throw new WorkspaceError("mailing-key-invalid", "apiKey");
  const lists = await listsOrRefusal(provider, key, fetcherOf(options), artistId).catch((error: unknown) => {
    if (error instanceof WorkspaceError) throw new WorkspaceError(error.code, "apiKey");
    throw error;
  });
  const values = { provider, apiKeyEncrypted: encryptSecret(key), listId: null, listName: null, connectedBy: actor.id, updatedAt: new Date() };
  await db.insert(mailingLists).values({ artistId, ...values }).onConflictDoUpdate({ target: mailingLists.artistId, set: values });
  log.info("mailing_list.connected", { artistId, provider, staffId: actor.id, lists: lists.length });
  return lists;
}

/** Pick which of the connected account's lists sign-ups go to. */
export async function chooseMailingList(db: Db, actor: Actor, artistId: string, listId: string, options: Options = {}) {
  await requireOnArtist(db, actor, artistId, "manage-mailing-list");
  const row = await connectionRow(db, artistId);
  if (!row) throw new WorkspaceError("mailing-not-connected");
  const list = (await listsOrRefusal(row.provider, keyOf(row), fetcherOf(options), artistId)).find((candidate) => candidate.id === listId);
  if (!list) throw new WorkspaceError("mailing-list-not-found", "listId");
  await db.update(mailingLists).set({ listId: list.id, listName: list.name, updatedAt: new Date() }).where(eq(mailingLists.artistId, artistId));
  log.info("mailing_list.list_chosen", { artistId, provider: row.provider, staffId: actor.id, listId: list.id });
}

/** Forget the connection, key and all. Sign-up Components stop showing until a list is connected again. */
export async function disconnectMailingList(db: Db, actor: Actor, artistId: string) {
  await requireOnArtist(db, actor, artistId, "manage-mailing-list");
  const removed = await db.delete(mailingLists).where(eq(mailingLists.artistId, artistId)).returning({ provider: mailingLists.provider });
  if (removed[0]) log.info("mailing_list.disconnected", { artistId, provider: removed[0].provider, staffId: actor.id });
}

/** The Artist's list sign-ups go to, if one is connected and picked: what Sites need to know. */
export async function liveMailingList(db: Pick<Db, "select">, artistId: string): Promise<MailingConnection | null> {
  const row = await connectionRow(db, artistId);
  return row?.listId ? { provider: row.provider, listId: row.listId, listName: row.listName } : null;
}

/** Sign a visitor up to the Artist's list. Service errors are logged (without the address) and become a kind outcome. */
export async function signUpToMailingList(db: Db, site: { id: string; artistId: string }, emailInput: string, options: Options = {}): Promise<SignUpOutcome> {
  const email = emailInput.trim();
  if (!isEmailAddress(email) || email.length > 320) return "invalid";
  const row = await connectionRow(db, site.artistId);
  const fields = { artistId: site.artistId, siteId: site.id, provider: row?.provider ?? null };
  if (!row?.listId) {
    log.warn("mailing_list.signup_failed", { ...fields, reason: "not-connected", status: null, detail: "" });
    return "unavailable";
  }
  // Each sign-up makes the service email the address: cap how often one address can be sent to, so nobody can flood someone's inbox.
  if (!(await takeAttempt(db, site.artistId, email, options.now ?? new Date()))) {
    log.info("mailing_list.signup_failed", { ...fields, reason: "limited", status: null, detail: "" });
    return "limited";
  }
  const key = decryptSecret(row.apiKeyEncrypted);
  if (key === null) {
    log.error("mailing_list.signup_failed", new Error("API key could not be decrypted"), { ...fields, reason: "key-unreadable" });
    return "unavailable";
  }
  const result = await PROVIDERS[row.provider].signUp(key, row.listId, email, fetcherOf(options));
  if (result.ok) {
    log.info("mailing_list.signed_up", fields);
    await countAction(db, site.id, "mailing-list-sign-up", options.now ?? new Date());
    return "sent";
  }
  const logged = { ...fields, reason: result.reason, status: result.status, detail: result.detail };
  // A refused or unsubscribed address is the visitor's; an unavailable service needs Staff to look.
  if (result.reason !== "unavailable") log.info("mailing_list.signup_failed", logged);
  else log.warn("mailing_list.signup_failed", logged);
  return result.reason;
}
