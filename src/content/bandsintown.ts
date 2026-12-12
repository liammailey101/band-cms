import { GIG_RULES } from "./publish-rules";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { BANDSINTOWN_ARTIST_MESSAGES } from "../admin/forms/messages";
import { checkFields, need } from "../admin/forms/problems";
import { CHECKS } from "../admin/forms/rules";
import { WorkspaceError } from "../admin/workspace-error";
import type { Db } from "../db/client";
import { artists, bandsintownConnections, gigs, type BandsintownGigFields, type GigDraft, type GigStatus } from "../db/schema";
import { log } from "../observability/log";
import { decryptSecret, encryptSecret } from "../security/secrets";
import { withdrawPendingApproval } from "./approval-records";
import { isLink } from "./fields";
import { defaultGigSlug } from "./gigs";
import { firstFreeSlug, lockArtistForSlugs, slugsInUse } from "./slugs";

/**
 * Bandsintown gig sync: Staff connect an Artist's Bandsintown (its name
 * there and the API key from Bandsintown for Artists), and its upcoming
 * events become Gigs, kept up to date by a scheduled sync (and "Sync now").
 * A Gig Staff have edited by hand is never overwritten: Bandsintown's newer
 * version waits on the Gig's screen for Staff to take or ignore. A Gig Staff
 * delete is not added back. The API key is stored encrypted and never logged.
 */

export type Fetch = typeof fetch;
type Options = { fetch?: Fetch; now?: Date };

const API = "https://rest.bandsintown.com";
const TIMEOUT_MS = 10_000;

/** One event as Bandsintown's API gives it (the parts we read). */
type BandsintownEvent = {
  id: string | number;
  datetime?: string;
  on_sale_datetime?: string;
  url?: string;
  title?: string;
  venue?: { name?: string; city?: string; country?: string };
  lineup?: string[];
  offers?: { type?: string; url?: string; status?: string }[];
};

class BandsintownError extends Error {
  constructor(
    readonly code: "bandsintown-key-invalid" | "bandsintown-artist-not-found" | "bandsintown-unavailable",
    readonly status: number | null,
  ) {
    super(code);
  }
}

/** GET from the API, refusing with the reason in our terms. */
async function call(fetcher: Fetch, path: string, key: string): Promise<unknown> {
  let response: Response;
  try {
    response = await fetcher(`${API}${path}${path.includes("?") ? "&" : "?"}app_id=${encodeURIComponent(key)}`, {
      headers: { accept: "application/json" },
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch {
    throw new BandsintownError("bandsintown-unavailable", null);
  }
  const body: unknown = await response.json().catch(() => null);
  const message = typeof body === "object" && body && "errorMessage" in body ? String((body as { errorMessage: unknown }).errorMessage) : "";
  if (response.status === 401 || response.status === 403) throw new BandsintownError("bandsintown-key-invalid", response.status);
  if (response.status === 404 || /not found/i.test(message)) throw new BandsintownError("bandsintown-artist-not-found", response.status);
  if (!response.ok || body === null) throw new BandsintownError("bandsintown-unavailable", response.status);
  return body;
}

const artistPath = (name: string) => `/artists/${encodeURIComponent(name)}`;

/** The Artist's upcoming events on Bandsintown. */
async function upcomingEvents(fetcher: Fetch, name: string, key: string): Promise<BandsintownEvent[]> {
  const body = await call(fetcher, `${artistPath(name)}/events?date=upcoming`, key);
  if (!Array.isArray(body)) throw new BandsintownError("bandsintown-unavailable", 200);
  return body.filter((event): event is BandsintownEvent => typeof event === "object" && event !== null && "id" in event);
}

/** An event as the Gig fields sync fills in; null for one we can't place (no date or venue). */
export function gigFieldsOfEvent(event: BandsintownEvent, artistNames: string[], now: Date): BandsintownGigFields | null {
  // Bandsintown gives the local date and time at the venue, as the Gig form takes them.
  const when = /^(\d{4}-\d{2}-\d{2})T(\d{2}:\d{2})/.exec(event.datetime ?? "");
  const venue = (event.venue?.name ?? "").trim().slice(0, 200);
  if (!when || !venue) return null;
  const tickets = (event.offers ?? []).find((offer) => (offer.type ?? "").toLowerCase() === "tickets" && offer.url && isLink(offer.url));
  const soldOut = (event.offers ?? []).some((offer) => /sold.?out/i.test(offer.status ?? ""));
  const onSaleLater = event.on_sale_datetime ? Date.parse(event.on_sale_datetime) > now.getTime() : false;
  const status: GigStatus = soldOut ? "sold-out" : onSaleLater ? "tickets-soon" : "on-sale";
  // The Artist itself heads the lineup, under its name here or on Bandsintown.
  const self = new Set(artistNames.map((name) => name.trim().toLowerCase()));
  return {
    date: when[1],
    time: when[2] === "00:00" ? null : when[2],
    venue,
    city: (event.venue?.city ?? "").trim().slice(0, 100),
    country: (event.venue?.country ?? "").trim().slice(0, 100),
    ticketUrl: tickets?.url ?? (event.url && isLink(event.url) ? event.url : null),
    status,
    supportActs: (event.lineup ?? []).map((name) => name.trim()).filter((name) => name && !self.has(name.toLowerCase())).slice(0, 20),
  };
}

const SYNCED_KEYS = ["date", "time", "venue", "city", "country", "ticketUrl", "status", "supportActs"] as const;
const syncedPart = (gig: BandsintownGigFields): BandsintownGigFields => Object.fromEntries(SYNCED_KEYS.map((key) => [key, gig[key]])) as BandsintownGigFields;
const same = (a: BandsintownGigFields, b: BandsintownGigFields) => JSON.stringify(syncedPart(a)) === JSON.stringify(syncedPart(b));

const connected = isNotNull(bandsintownConnections.apiKeyEncrypted);

/** The Artist's live connection, or null when never connected or disconnected. */
async function connectionOf(db: Pick<Db, "select">, artistId: string) {
  const [row] = await db.select().from(bandsintownConnections).where(and(eq(bandsintownConnections.artistId, artistId), connected));
  return row ? { ...row, apiKeyEncrypted: row.apiKeyEncrypted! } : null;
}

const fetcherOf = (options: Options) => options.fetch ?? fetch;

/** The Artist's connection and Gigs waiting on a decision, for its Staff screen. */
export async function bandsintownForStaff(db: Db, actor: Actor, artistId: string) {
  await requireOnArtist(db, actor, artistId, "manage-gig-sync");
  const [[artist], connection, held] = await Promise.all([
    db.select({ id: artists.id, name: artists.name }).from(artists).where(eq(artists.id, artistId)),
    connectionOf(db, artistId),
    db
      .select({ id: gigs.id, date: gigs.date, venue: gigs.venue, city: gigs.city, draft: gigs.draft })
      .from(gigs)
      .where(and(eq(gigs.artistId, artistId), isNotNull(gigs.bandsintownPending)))
      .orderBy(asc(gigs.date)),
  ]);
  return {
    artist,
    connection: connection && {
      bandsintownArtist: connection.bandsintownArtist,
      publishNew: connection.publishNew,
      lastSyncedAt: connection.lastSyncedAt,
      lastSyncError: connection.lastSyncError,
      lastSyncCounts: connection.lastSyncCounts,
    },
    held: held.map((gig) => ({ id: gig.id, date: gig.draft?.date ?? gig.date, venue: gig.draft?.venue ?? gig.venue, city: gig.draft?.city ?? gig.city })),
  };
}

/** The pasted API key, trimmed; Bandsintown itself says whether it works. */
function apiKeyOf(form: FormData) {
  const key = String(form.get("apiKey") ?? "").trim();
  if (!key || key.length > 200) throw new WorkspaceError("bandsintown-key-invalid", "apiKey");
  return key;
}

/**
 * Connect the Artist's Bandsintown, checking the name and key work, then
 * sync its upcoming Gigs at once. Replaces any earlier connection.
 */
export async function connectBandsintown(db: Db, actor: Actor, artistId: string, form: FormData, options: Options = {}) {
  await requireOnArtist(db, actor, artistId, "manage-gig-sync");
  const { bandsintownArtist: name, apiKey: key } = checkFields({
    bandsintownArtist: () => need(CHECKS.name(String(form.get("bandsintownArtist") ?? "")), "bandsintownArtist", BANDSINTOWN_ARTIST_MESSAGES),
    apiKey: () => apiKeyOf(form),
  });
  try {
    await call(fetcherOf(options), artistPath(name), key);
  } catch (error) {
    if (!(error instanceof BandsintownError)) throw error;
    log.warn("bandsintown.connect_failed", { artistId, reason: error.code, status: error.status });
    throw new WorkspaceError(error.code, error.code === "bandsintown-artist-not-found" ? "bandsintownArtist" : error.code === "bandsintown-key-invalid" ? "apiKey" : undefined);
  }
  const publishNew = form.get("publishNew") === "on";
  const values = { bandsintownArtist: name, apiKeyEncrypted: encryptSecret(key), publishNew, lastSyncError: null, connectedBy: actor.id };
  // Reconnecting the same Bandsintown artist remembers its events, so Gigs Staff deleted stay deleted.
  const sameArtist = sql`lower(${bandsintownConnections.bandsintownArtist}) = lower(${name})`;
  await db
    .insert(bandsintownConnections)
    .values({ artistId, ...values })
    .onConflictDoUpdate({ target: bandsintownConnections.artistId, set: { ...values, seenEventIds: sql`case when ${sameArtist} then ${bandsintownConnections.seenEventIds} else '[]'::jsonb end` } });
  log.info("bandsintown.connected", { artistId, staffId: actor.id, publishNew });
  const result = await syncArtist(db, artistId, options);
  if (result && "error" in result) throw new WorkspaceError(result.error);
  return result;
}

/** Forget the connection's key. Synced Gigs stay, as ordinary Gigs; the events seen are kept for a reconnect. */
export async function disconnectBandsintown(db: Db, actor: Actor, artistId: string) {
  await requireOnArtist(db, actor, artistId, "manage-gig-sync");
  const removed = await db
    .update(bandsintownConnections)
    .set({ apiKeyEncrypted: null })
    .where(and(eq(bandsintownConnections.artistId, artistId), connected))
    .returning({ artistId: bandsintownConnections.artistId });
  if (removed.length > 0) log.info("bandsintown.disconnected", { artistId, staffId: actor.id });
}

/** "Sync now", from the Staff screen. */
export async function syncBandsintownNow(db: Db, actor: Actor, artistId: string, options: Options = {}) {
  await requireOnArtist(db, actor, artistId, "manage-gig-sync");
  if (!(await connectionOf(db, artistId))) throw new WorkspaceError("bandsintown-not-connected");
  const result = await syncArtist(db, artistId, options);
  if (result && "error" in result) throw new WorkspaceError(result.error);
  return result;
}

/** The Gig's fields as shown now: its Draft if it has one, else the live Gig. */
const shownOf = (gig: typeof gigs.$inferSelect): GigDraft =>
  gig.draft ?? {
    slug: gig.slug,
    date: gig.date,
    time: gig.time,
    venue: gig.venue,
    city: gig.city,
    country: gig.country,
    ticketUrl: gig.ticketUrl,
    status: gig.status,
    supportActs: gig.supportActs,
    setList: gig.setList,
    galleryUrl: gig.galleryUrl,
  };

/**
 * Bring one Artist's Gigs up to date with Bandsintown. Each event not seen
 * before becomes a Gig (live, or a Draft, as the connection says); a synced
 * Gig nobody has edited takes Bandsintown's changes; one edited by hand
 * keeps its edits, with Bandsintown's version held for Staff to decide.
 * Refusals are recorded on the connection for its screen, not thrown.
 */
export async function syncArtist(db: Db, artistId: string, options: Options = {}) {
  const now = options.now ?? new Date();
  const connection = await connectionOf(db, artistId);
  if (!connection) return null;
  const started = performance.now();
  const key = decryptSecret(connection.apiKeyEncrypted);
  let events: BandsintownEvent[];
  try {
    if (key === null) throw new BandsintownError("bandsintown-key-invalid", null);
    events = await upcomingEvents(fetcherOf(options), connection.bandsintownArtist, key);
  } catch (error) {
    if (!(error instanceof BandsintownError)) throw error;
    log.warn("bandsintown.sync_failed", { artistId, reason: error.code, status: error.status });
    await db.update(bandsintownConnections).set({ lastSyncedAt: now, lastSyncError: error.code }).where(eq(bandsintownConnections.artistId, artistId));
    return { error: error.code };
  }

  const [artist] = await db.select({ name: artists.name }).from(artists).where(eq(artists.id, artistId));
  const counts = { added: 0, updated: 0, held: 0 };
  const selfNames = [artist?.name ?? "", connection.bandsintownArtist];
  const finished = await db.transaction(async (tx) => {
    await lockArtistForSlugs(tx, artistId);
    // Read again under the lock: a sync running at the same time may have just recorded events.
    const [current] = await tx.select({ seenEventIds: bandsintownConnections.seenEventIds }).from(bandsintownConnections).where(and(eq(bandsintownConnections.artistId, artistId), connected)).for("update");
    if (!current) return false;
    const seen = new Set(current.seenEventIds);
    const existing = await tx.select().from(gigs).where(and(eq(gigs.artistId, artistId), isNotNull(gigs.bandsintownId)));
    const byEvent = new Map(existing.map((gig) => [gig.bandsintownId!, gig]));
    const used = slugsInUse(await tx.select({ slug: gigs.slug, draft: gigs.draft }).from(gigs).where(eq(gigs.artistId, artistId)));
    for (const event of events) {
      const eventId = String(event.id);
      const fields = gigFieldsOfEvent(event, selfNames, now);
      if (!fields) continue;
      const gig = byEvent.get(eventId);
      if (!gig) {
        // Seen before but gone: Staff deleted it. Not added back.
        if (seen.has(eventId)) continue;
        seen.add(eventId);
        const slug = firstFreeSlug(used, defaultGigSlug(fields));
        used.add(slug);
        const draft: GigDraft = { slug, ...fields, setList: [], galleryUrl: null };
        // Published only when it has what any Gig needs to be (#121); otherwise it waits as a Draft.
        const live = connection.publishNew && GIG_RULES.check(draft).length === 0;
        await tx.insert(gigs).values({
          artistId,
          ...draft,
          draft: live ? null : draft,
          publishedAt: live ? now : null,
          bandsintownId: eventId,
          bandsintownFields: fields,
        });
        counts.added++;
        continue;
      }
      seen.add(eventId);
      if (gig.bandsintownFields && same(gig.bandsintownFields, fields)) continue;
      const shown = shownOf(gig);
      const editedByHand = gig.bandsintownFields ? !same(shown, gig.bandsintownFields) : true;
      if (editedByHand) {
        if (!gig.bandsintownPending || !same(gig.bandsintownPending, fields)) {
          await tx.update(gigs).set({ bandsintownPending: fields }).where(eq(gigs.id, gig.id));
          counts.held++;
        }
        continue;
      }
      // Live, and Bandsintown's fields would leave it lacking what a Gig needs to be published (#121): held for Staff, as hand edits are.
      if (gig.publishedAt && GIG_RULES.check({ ...shown, ...fields }).length > 0) {
        if (!gig.bandsintownPending || !same(gig.bandsintownPending, fields)) {
          await tx.update(gigs).set({ bandsintownPending: fields }).where(eq(gigs.id, gig.id));
          counts.held++;
        }
        continue;
      }
      // Untouched since the last sync: take Bandsintown's fields, live and in any Draft, changing nothing else.
      const draft = gig.publishedAt ? gig.draft && { ...gig.draft, ...fields } : { ...shown, ...fields };
      await tx.update(gigs).set({ ...fields, draft, bandsintownFields: fields, bandsintownPending: null }).where(eq(gigs.id, gig.id));
      counts.updated++;
    }
    await tx
      .update(bandsintownConnections)
      .set({ seenEventIds: [...seen], lastSyncedAt: now, lastSyncError: null, lastSyncCounts: counts })
      .where(eq(bandsintownConnections.artistId, artistId));
    return true;
  });
  if (!finished) return null;
  log.info("bandsintown.synced", { artistId, events: events.length, ...counts, durationMs: Math.round(performance.now() - started) });
  return counts;
}

/** Sync every connected Artist, one after another: the scheduled job. */
export async function syncAllBandsintown(db: Db, options: Options = {}) {
  const artistsConnected = await db.select({ artistId: bandsintownConnections.artistId }).from(bandsintownConnections).where(connected);
  let failed = 0;
  for (const { artistId } of artistsConnected) {
    try {
      const result = await syncArtist(db, artistId, options);
      if (result && "error" in result) failed++;
    } catch (error) {
      failed++;
      log.error("bandsintown.sync_crashed", error, { artistId });
    }
  }
  log.info("bandsintown.sync_all", { artists: artistsConnected.length, failed });
  return { artists: artistsConnected.length, failed };
}

/** A Gig's held Bandsintown changes, for its screen: what would change, field by field. */
export async function pendingBandsintownChanges(db: Pick<Db, "select">, artistId: string, gigId: string) {
  if (!isUuid(gigId)) return null;
  const [gig] = await db.select().from(gigs).where(and(eq(gigs.id, gigId), eq(gigs.artistId, artistId)));
  if (!gig?.bandsintownPending) return null;
  const shown = shownOf(gig);
  const pending = gig.bandsintownPending;
  return SYNCED_KEYS.filter((key) => JSON.stringify(shown[key]) !== JSON.stringify(pending[key])).map((key) => ({ key, now: shown[key], bandsintown: pending[key] }));
}

/**
 * Staff decide on a Gig's held Bandsintown changes: "take" puts them in the
 * Gig's Draft (to check and publish as usual); "keep" ignores them until
 * Bandsintown changes the Gig again.
 */
export async function decideBandsintownChanges(db: Db, actor: Actor, artistId: string, gigId: string, decision: "take" | "keep") {
  await requireOnArtist(db, actor, artistId, "edit-content");
  if (!isUuid(gigId)) throw new WorkspaceError("gig-not-found");
  await db.transaction(async (tx) => {
    const [gig] = await tx.select().from(gigs).where(and(eq(gigs.id, gigId), eq(gigs.artistId, artistId))).for("update");
    if (!gig) throw new WorkspaceError("gig-not-found");
    const pending = gig.bandsintownPending;
    if (!pending) throw new WorkspaceError("bandsintown-nothing-pending");
    if (decision === "keep") {
      // Counted as synced, so only Bandsintown's next change asks again.
      await tx.update(gigs).set({ bandsintownFields: pending, bandsintownPending: null }).where(eq(gigs.id, gig.id));
    } else {
      const draft: GigDraft = { ...shownOf(gig), ...pending };
      await tx
        .update(gigs)
        .set(gig.publishedAt ? { draft, bandsintownFields: pending, bandsintownPending: null } : { ...draft, draft, bandsintownFields: pending, bandsintownPending: null })
        .where(eq(gigs.id, gig.id));
      await withdrawPendingApproval(tx, "gig", gig.id);
    }
  });
  log.info("bandsintown.changes_decided", { artistId, gigId, decision, staffId: actor.id });
}

