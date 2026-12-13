import { eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { artistCacheVersions } from "../db/schema";
import { takeoverEdgesQuery } from "./home-takeover";

/**
 * Site pages kept between changes (#152). Every table a Site page reads has a database trigger that
 * counts its Artist's changes (artist_cache_versions, drizzle/0043), so a page is cached under the
 * Artist's count, and the first view after any change, however it was made, loads afresh. What
 * depends on the visitor is loaded on every view (src/components/page-data.ts `visitorSlots`).
 */

/** Longest an entry is kept even when nothing changes, as a safety net. */
const LONGEST_LIFE_MS = 5 * 60_000;

/** The Artist's change count: 0 before anything has changed. */
export async function artistCacheVersion(db: Pick<Db, "select">, artistId: string) {
  const [row] = await db.select({ version: artistCacheVersions.version }).from(artistCacheVersions).where(eq(artistCacheVersions.artistId, artistId));
  return row?.version ?? 0;
}

/** When the next scheduled item goes live (a News post, Release...) or a Home takeover starts or ends, which changes pages without a write; null if none is due. */
export async function nextScheduledChange(db: Pick<Db, "execute">, artistId: string, now: Date) {
  // The Content types that can be scheduled to go live (Pages and the rest go live when published).
  const tables = ["news_posts", "gigs", "releases", "photo_galleries", "video_galleries", "songs"];
  const union = sql.join(
    tables.map((table) => sql`select min(published_at) as at from ${sql.identifier(table)} where artist_id = ${artistId} and published_at > ${now.toISOString()}`),
    sql` union all `,
  );
  // A Home takeover starting or ending changes what the home address shows.
  const result = await db.execute<{ next: string | Date | null }>(sql`select min(at) as next from (${union} union all ${takeoverEdgesQuery(artistId, now)}) scheduled`);
  const next = result.rows[0]?.next;
  return next ? new Date(next) : null;
}

/** Until when a page loaded `now` may be kept: the next scheduled change, and never long. */
export function cacheEntryLife(now: Date, nextChange: Date | null) {
  const longest = new Date(now.getTime() + LONGEST_LIFE_MS);
  return nextChange && nextChange < longest ? nextChange : longest;
}

/** A small in-memory cache that drops the least recently used entry when full, and each entry when it expires. */
export class PageCache<T> {
  private readonly entries = new Map<string, { value: T; expiresAt: Date }>();

  constructor(private readonly size: number) {}

  get(key: string, now: Date) {
    const entry = this.entries.get(key);
    if (!entry) return undefined;
    this.entries.delete(key);
    if (now >= entry.expiresAt) return undefined;
    this.entries.set(key, entry);
    return entry.value;
  }

  set(key: string, value: T, expiresAt: Date) {
    this.entries.delete(key);
    this.entries.set(key, { value, expiresAt });
    while (this.entries.size > this.size) this.entries.delete(this.entries.keys().next().value as string);
  }
}

/** Keeps what `load` gives under `key` (which names the Artist's change count) for as long as a cached page, and gives it back until then. */
export async function keptFor<T>(cache: PageCache<T>, key: string, now: Date, load: () => Promise<T>) {
  const kept = cache.get(key, now);
  if (kept !== undefined) return kept;
  const value = await load();
  cache.set(key, value, cacheEntryLife(now, null));
  return value;
}

/**
 * A page's query string that notes which of its parameters Components read (`read`), or `"all"` once
 * one reads the whole of it (a form's return address), so a cached page is keyed by those alone and
 * tracking parameters (`?utm_source=...`) don't each make an entry.
 */
export class WatchedQuery extends URLSearchParams {
  read: Set<string> | "all" = new Set();

  private note(name: string) {
    if (this.read !== "all") this.read.add(name);
  }

  private all() {
    this.read = "all";
  }

  override get(name: string) {
    this.note(name);
    return super.get(name);
  }

  override getAll(name: string) {
    this.note(name);
    return super.getAll(name);
  }

  override has(name: string, value?: string) {
    this.note(name);
    return value === undefined ? super.has(name) : super.has(name, value);
  }

  override toString() {
    this.all();
    return super.toString();
  }

  override entries() {
    this.all();
    return super.entries();
  }

  override keys() {
    this.all();
    return super.keys();
  }

  override values() {
    this.all();
    return super.values();
  }

  override forEach(callback: (value: string, key: string, parent: URLSearchParams) => void, thisArg?: unknown) {
    this.all();
    super.forEach(callback, thisArg);
  }

  override [Symbol.iterator]() {
    this.all();
    return super[Symbol.iterator]();
  }
}

/** The part of a query string that the parameters `read` pick out, in a stable order. */
export function queryKey(search: string, read: readonly string[] | "all") {
  if (read === "all") return search;
  const query = new URLSearchParams(search);
  return JSON.stringify(read.map((name) => [name, query.getAll(name)]));
}
