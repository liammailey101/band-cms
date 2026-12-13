import { and, asc, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { searchWhere } from "../db/like";
import type { ListFilter } from "../admin/lists/list-filter";
import { countRows, fetchPage, limited, type PageRequest } from "@/db/paging";
import type { Db } from "../db/client";
import { artists, fanInvites, fanSessions, fanSignInLinks, fans } from "../db/schema";
import type { Mailer } from "../email/mailer";
import { normaliseEmail } from "../admin/sign-in";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { log } from "../observability/log";
import { hashToken, newToken } from "../security/tokens";
import { countAction } from "../analytics/count-action";

/** How long an emailed Fan sign-in link works for. */
export const FAN_LINK_LIFETIME_MS = 60 * 60 * 1000;
/** At most this many unused sign-in links per address and Artist in a link's lifetime: more asks send nothing, so the form can't flood an inbox. */
export const FAN_LINKS_PER_LIFETIME = 3;
/** How long a Fan stays signed in on a Site. */
export const FAN_SESSION_LIFETIME_MS = 90 * 24 * 60 * 60 * 1000;

/** The cookie holding a Fan's session on one Site's address. */
export const FAN_COOKIE = "bc_fan";

/** The Site path a Fan's emailed link opens, to confirm signing in. */
export const FAN_VERIFY_PATH = "/_fans/verify";

/** What the Fan club Component tells a visitor after a form, carried in the address's `fan`. */
export const FAN_NOTICES = ["sent", "invalid", "signed-in", "signed-out"] as const;
export type FanNotice = (typeof FAN_NOTICES)[number];

/** A Site path with a Fan club notice added to its query, replacing any earlier one. */
export function withFanNotice(path: string, notice: FanNotice) {
  const url = new URL(safeReturnPath(path), "http://site.invalid");
  // safeReturnPath has already normalised the path, so setting the query can't reshape it.
  url.searchParams.set("fan", notice);
  return url.pathname + url.search;
}

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** A Site, as far as Fan sign-in cares: which one, and whose it is. */
export type FanSite = { id: string; artistId: string };

/** Whether an address looks like an email address, before sending to it. */
export function isEmailAddress(email: string) {
  const trimmed = email.trim();
  return trimmed.length <= 320 && EMAIL_PATTERN.test(trimmed);
}

/**
 * A Site path a link may send a Fan back to: one of the Site's own paths,
 * never another site's. Checked after the URL is normalised too, since
 * dot segments ("/.//evil.example") can turn into "//evil.example".
 */
export function safeReturnPath(path: string) {
  if (path.length > 500 || !/^\/(?![/\\])[\x21-\x7e]*$/.test(path)) return "/";
  const base = "http://site.invalid";
  const url = new URL(path, base);
  const normalised = url.pathname + url.search;
  return url.origin === base && !/^\/[/\\]/.test(normalised) ? normalised : "/";
}

/**
 * Email a sign-in link for this Artist's Fan club. It signs in a Fan already
 * in the club, or makes the address a Fan once the link is used. The form says
 * the same either way, so it never reveals who is a Fan.
 */
export async function requestFanSignInLink(
  db: Db,
  mailer: Mailer,
  input: { site: FanSite; siteOrigin: string; email: string; optIn: boolean; returnPath: string; now?: Date },
) {
  const now = input.now ?? new Date();
  const email = normaliseEmail(input.email);
  const [artist] = await db.select({ name: artists.name }).from(artists).where(eq(artists.id, input.site.artistId));
  if (!artist) {
    log.warn("fan.sign_in_link.artist_missing", { artistId: input.site.artistId, siteId: input.site.id });
    return;
  }
  const [existing] = await db
    .select({ id: fans.id })
    .from(fans)
    .where(and(eq(fans.artistId, input.site.artistId), eq(fans.email, email)));
  const [recent] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(fanSignInLinks)
    .where(
      and(
        eq(fanSignInLinks.artistId, input.site.artistId),
        eq(fanSignInLinks.email, email),
        isNull(fanSignInLinks.usedAt),
        gt(fanSignInLinks.expiresAt, now),
      ),
    );
  if (recent.count >= FAN_LINKS_PER_LIFETIME) {
    log.info("fan.sign_in_link.throttled", { artistId: input.site.artistId, siteId: input.site.id });
    return;
  }
  const token = newToken();
  await db.insert(fanSignInLinks).values({
    artistId: input.site.artistId,
    siteId: input.site.id,
    email,
    optIn: input.optIn,
    returnPath: safeReturnPath(input.returnPath),
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + FAN_LINK_LIFETIME_MS),
  });
  await mailer.send({ kind: "fan-sign-in", to: email, artistName: artist.name, link: `${input.siteOrigin}${FAN_VERIFY_PATH}?token=${token}` });
  log.info("fan.sign_in_link.requested", { artistId: input.site.artistId, siteId: input.site.id, existing: Boolean(existing), optIn: input.optIn });
}

/**
 * Use a Fan's emailed link on one of the Artist's Sites: the address joins the
 * Fan club if it isn't in it yet, a ticked email opt-in is recorded with its
 * date, and a new session starts. Null when the link is unknown, used,
 * expired, or another Artist's.
 */
export async function redeemFanSignInLink(db: Db, input: { site: FanSite; token: string; now?: Date }) {
  const now = input.now ?? new Date();
  if (!input.token) return null;
  const result = await db.transaction(async (tx) => {
    // Claimed in one statement, so two uses at once can't both win.
    const [link] = await tx
      .update(fanSignInLinks)
      .set({ usedAt: now })
      .where(
        and(
          eq(fanSignInLinks.tokenHash, hashToken(input.token)),
          eq(fanSignInLinks.artistId, input.site.artistId),
          isNull(fanSignInLinks.usedAt),
          gt(fanSignInLinks.expiresAt, now),
        ),
      )
      .returning();
    if (!link) return null;
    const fan = await joinOrSignIn(tx as unknown as Db, link, now);
    const sessionToken = newToken();
    const expiresAt = new Date(now.getTime() + FAN_SESSION_LIFETIME_MS);
    await tx.insert(fanSessions).values({ fanId: fan.id, tokenHash: hashToken(sessionToken), expiresAt });
    return { sessionToken, expiresAt, fanId: fan.id, joined: fan.joined, returnPath: link.returnPath };
  });
  if (!result) {
    log.info("fan.sign_in.failed", { artistId: input.site.artistId, siteId: input.site.id, reason: "link-unknown-used-or-expired" });
    return null;
  }
  log.info(result.joined ? "fan.joined" : "fan.signed_in", { artistId: input.site.artistId, siteId: input.site.id, fanId: result.fanId });
  if (result.joined) await countAction(db, input.site.id, "fan-club-join", now);
  return result;
}

/**
 * The Fan for a used link: an existing Fan signing in again, or a new one,
 * who gets the Artist's next member number and is linked to the Fan who
 * invited them, if any. Runs inside the link's transaction.
 */
async function joinOrSignIn(tx: Db, link: typeof fanSignInLinks.$inferSelect, now: Date): Promise<{ id: string; joined: boolean }> {
  const [existing] = await tx
    .update(fans)
    .set({
      lastSignedInAt: now,
      // Opting in again keeps the first consent date; an unticked box withdraws nothing (withdrawing is a later feature).
      newsletterOptIn: sql`${fans.newsletterOptIn} or ${link.optIn}`,
      newsletterConsentAt: sql`coalesce(${fans.newsletterConsentAt}, ${link.optIn ? now : null}::timestamptz)`,
    })
    .where(and(eq(fans.artistId, link.artistId), eq(fans.email, link.email)))
    .returning({ id: fans.id });
  if (existing) return { id: existing.id, joined: false };
  // The Artist's row is locked until the transaction ends, so two Fans joining at once get different numbers.
  const [counter] = await tx
    .update(artists)
    .set({ lastMemberNumber: sql`${artists.lastMemberNumber} + 1` })
    .where(eq(artists.id, link.artistId))
    .returning({ memberNumber: artists.lastMemberNumber });
  const [invite] = await tx
    .select({ fanId: fanInvites.fanId })
    .from(fanInvites)
    .where(and(eq(fanInvites.artistId, link.artistId), eq(fanInvites.email, link.email)))
    .orderBy(desc(fanInvites.createdAt))
    .limit(1);
  const [fan] = await tx
    .insert(fans)
    .values({
      artistId: link.artistId,
      email: link.email,
      memberNumber: counter.memberNumber,
      invitedByFanId: invite?.fanId ?? null,
      newsletterOptIn: link.optIn,
      newsletterConsentAt: link.optIn ? now : null,
      lastSignedInAt: now,
    })
    // The same address joining from two links at once: the other won, so this is a sign-in (its number goes unused).
    .onConflictDoNothing({ target: [fans.artistId, fans.email] })
    .returning({ id: fans.id });
  return fan ? { id: fan.id, joined: true } : joinOrSignIn(tx, link, now);
}

/** The Fan signed in by this session token, on a Site of their own Artist; null otherwise. */
export async function findSignedInFan(db: Pick<Db, "select">, input: { artistId: string; sessionToken: string; now?: Date }) {
  if (!input.sessionToken) return null;
  const [found] = await db
    .select({ id: fans.id, email: fans.email, memberNumber: fans.memberNumber, joinedAt: fans.createdAt, newsletterOptIn: fans.newsletterOptIn })
    .from(fanSessions)
    .innerJoin(fans, eq(fanSessions.fanId, fans.id))
    .where(and(eq(fanSessions.tokenHash, hashToken(input.sessionToken)), eq(fans.artistId, input.artistId), gt(fanSessions.expiresAt, input.now ?? new Date())));
  return found ?? null;
}

/** Sign a Fan out: the session stops working. */
export async function endFanSession(db: Db, sessionToken: string) {
  if (!sessionToken) return;
  const [ended] = await db.delete(fanSessions).where(eq(fanSessions.tokenHash, hashToken(sessionToken))).returning({ fanId: fanSessions.fanId });
  if (ended) log.info("fan.signed_out", { fanId: ended.fanId });
}

/** An Artist's name and Fans, newest first, for Staff who may see them. */
export async function listFans(db: Db, actor: Actor, artistId: string, options: { filter?: ListFilter; page?: PageRequest } = {}) {
  await requireOnArtist(db, actor, artistId, "view-fans");
  const { filter = {}, page } = options;
  const [artist] = await db.select({ id: artists.id, name: artists.name }).from(artists).where(eq(artists.id, artistId));
  const where = and(
    eq(fans.artistId, artistId),
    searchWhere(filter.q, fans.email),
    filter.newsletter === "yes" ? eq(fans.newsletterOptIn, true) : filter.newsletter === "no" ? eq(fans.newsletterOptIn, false) : undefined,
  );
  const order = filter.sort === "oldest" ? [asc(fans.createdAt), asc(fans.email)] : filter.sort === "email" ? [asc(fans.email)] : [desc(fans.createdAt), asc(fans.email)];
  const found = await fetchPage(page, () => countRows(db, fans, where), (limit, offset) =>
    limited(
      db
        .select({ id: fans.id, email: fans.email, memberNumber: fans.memberNumber, newsletterOptIn: fans.newsletterOptIn, newsletterConsentAt: fans.newsletterConsentAt, createdAt: fans.createdAt, lastSignedInAt: fans.lastSignedInAt })
        .from(fans)
        .where(where)
        .orderBy(...order)
        .$dynamic(),
      limit,
      offset,
    ),
  );
  return { artist, fans: found };
}
