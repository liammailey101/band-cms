import { and, eq, gt, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { artists, fanInvites } from "../db/schema";
import type { Mailer } from "../email/mailer";
import { normaliseEmail } from "../admin/sign-in";
import { log } from "../observability/log";
import { isEmailAddress, safeReturnPath, type FanSite } from "./fan-sign-in";

/** How many friends one Fan may invite in a day, so the form can't be used to send mail in bulk. */
export const FAN_INVITES_PER_DAY = 10;

const DAY_MS = 24 * 60 * 60 * 1000;

/** How long before the same address can be invited to the same Fan club again, by anyone. */
export const FAN_INVITE_REPEAT_MS = 7 * 24 * 60 * 60 * 1000;

/** How inviting a friend went: sent, or why not. The Invite a friend Component shows each. */
export const INVITE_OUTCOMES = ["sent", "invalid", "limit"] as const;
export type InviteOutcome = (typeof INVITE_OUTCOMES)[number];

/**
 * Where an invitation may link: a Page of the Site, with no query and not
 * one of the platform's own `/_` addresses (so a Fan can't make the email
 * open a sign-in link of their own).
 */
export function invitePagePath(path: string) {
  const page = safeReturnPath(path).split("?")[0];
  return page.startsWith("/_") ? "/" : page;
}

/**
 * A signed-in Fan invites a friend by email to join the Artist's Fan club.
 * The email links to the Site's sign-up Page; when the friend joins, they
 * are recorded as invited by this Fan. The email never says who invited
 * them, so it can't be used to reveal a Fan's address.
 */
export async function inviteFriend(
  db: Db,
  mailer: Mailer,
  input: { site: FanSite; siteOrigin: string; fan: { id: string; email: string }; email: string; signUpPath: string; now?: Date },
): Promise<InviteOutcome> {
  const now = input.now ?? new Date();
  const email = normaliseEmail(input.email);
  const context = { artistId: input.site.artistId, siteId: input.site.id, fanId: input.fan.id };
  if (!isEmailAddress(email) || email === input.fan.email) {
    log.info("fan.invite.refused", { ...context, reason: "invalid" });
    return "invalid";
  }
  const [artist] = await db.select({ name: artists.name }).from(artists).where(eq(artists.id, input.site.artistId));
  if (!artist) {
    log.warn("fan.invite.artist_missing", context);
    return "invalid";
  }
  const outcome = await db.transaction(async (tx) => {
    // One invitation at a time per Fan, so posting many at once can't pass the daily limit.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${input.fan.id}))`);
    const [recent] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(fanInvites)
      .where(and(eq(fanInvites.fanId, input.fan.id), gt(fanInvites.createdAt, new Date(now.getTime() - DAY_MS))));
    if (recent.count >= FAN_INVITES_PER_DAY) return "limit" as const;
    const [repeat] = await tx
      .select({ id: fanInvites.id })
      .from(fanInvites)
      .where(and(eq(fanInvites.artistId, input.site.artistId), eq(fanInvites.email, email), gt(fanInvites.createdAt, new Date(now.getTime() - FAN_INVITE_REPEAT_MS))))
      .limit(1);
    // Invited lately (by anyone): the Fan hears it went, but no second email goes, so nobody can be flooded.
    if (repeat) return "repeat" as const;
    await tx.insert(fanInvites).values({ artistId: input.site.artistId, fanId: input.fan.id, email, createdAt: now });
    return "new" as const;
  });
  if (outcome === "limit") {
    log.info("fan.invite.refused", { ...context, reason: "limit" });
    return "limit";
  }
  if (outcome === "repeat") {
    log.info("fan.invite.refused", { ...context, reason: "recently-invited" });
    return "sent";
  }
  await mailer.send({ kind: "fan-invite", to: email, artistName: artist.name, link: `${input.siteOrigin}${invitePagePath(input.signUpPath)}` });
  log.info("fan.invite.sent", context);
  return "sent";
}
