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

/** How inviting a friend went: sent, or why not. */
export type InviteOutcome = "sent" | "invalid" | "limit";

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
  const [recent] = await db
    .select({ count: sql<number>`count(*)::int` })
    .from(fanInvites)
    .where(and(eq(fanInvites.fanId, input.fan.id), gt(fanInvites.createdAt, new Date(now.getTime() - DAY_MS))));
  if (recent.count >= FAN_INVITES_PER_DAY) {
    log.info("fan.invite.refused", { ...context, reason: "limit" });
    return "limit";
  }
  const [artist] = await db.select({ name: artists.name }).from(artists).where(eq(artists.id, input.site.artistId));
  if (!artist) return "invalid";
  await db.insert(fanInvites).values({ artistId: input.site.artistId, fanId: input.fan.id, email, createdAt: now });
  await mailer.send({ kind: "fan-invite", to: email, artistName: artist.name, link: `${input.siteOrigin}${safeReturnPath(input.signUpPath)}` });
  log.info("fan.invite.sent", context);
  return "sent";
}
