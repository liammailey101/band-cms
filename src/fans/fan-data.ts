import { and, asc, desc, eq, sql } from "drizzle-orm";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "../db/client";
import { artists, fanDataRequests, fanInvites, fanSessions, fanSignInLinks, fanStories, fanStoryPhotos, fans, gigs, staff, type FanDataRequestKind } from "../db/schema";
import { requireOnArtist, type Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { mediaKeys, mediaStorage, type MediaStorage } from "../media/storage";
import { log } from "../observability/log";

/**
 * Fans' data rights (UK GDPR): Staff who may see an Artist's Fans export the
 * whole list with its consent records, export one Fan's data when they ask
 * to see it, and delete a Fan when they ask to be forgotten. Each request is
 * recorded (fan_data_requests) and logged, naming the Fan only by member number.
 */

type Options = { storage?: MediaStorage };

/** Record and log one Fan data request. */
async function recordRequest(db: Pick<Db, "insert">, actor: Actor, artistId: string, kind: FanDataRequestKind, detail: { memberNumber?: number; fanCount?: number }) {
  await db.insert(fanDataRequests).values({ artistId, kind, staffId: actor.id, memberNumber: detail.memberNumber ?? null, fanCount: detail.fanCount ?? null });
  log.info("fan.data_request", { artistId, staffId: actor.id, kind, memberNumber: detail.memberNumber ?? null, fanCount: detail.fanCount ?? null });
}

/** A spreadsheet cell: quoted, and with formula characters made harmless so spreadsheets show the text rather than run it. */
function csvCell(value: string | number | null) {
  const text = value === null ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

const iso = (date: Date | null) => (date ? date.toISOString() : null);

/** The Artist's whole Fan list as CSV, with consent records, oldest member first. Recorded as a request. */
export async function exportFanList(db: Db, actor: Actor, artistId: string) {
  await requireOnArtist(db, actor, artistId, "view-fans");
  const inviter = alias(fans, "inviter");
  const rows = await db
    .select({
      memberNumber: fans.memberNumber,
      email: fans.email,
      joined: fans.createdAt,
      lastSignedIn: fans.lastSignedInAt,
      optIn: fans.newsletterOptIn,
      consentAt: fans.newsletterConsentAt,
      invitedBy: inviter.memberNumber,
    })
    .from(fans)
    .leftJoin(inviter, eq(inviter.id, fans.invitedByFanId))
    .where(eq(fans.artistId, artistId))
    .orderBy(asc(fans.memberNumber));
  const header = ["Member number", "Email", "Joined", "Last signed in", "Email sign-up", "Email sign-up agreed", "Invited by member number"];
  const lines = rows.map((row) =>
    [row.memberNumber, row.email, iso(row.joined), iso(row.lastSignedIn), row.optIn ? "Yes" : "No", iso(row.consentAt), row.invitedBy].map(csvCell).join(","),
  );
  await recordRequest(db, actor, artistId, "list-export", { fanCount: rows.length });
  return [header.map(csvCell).join(","), ...lines].join("\r\n") + "\r\n";
}

/** One Fan of the Artist, for Staff who may see Fans. */
export async function findFan(db: Db, actor: Actor, artistId: string, fanId: string) {
  await requireOnArtist(db, actor, artistId, "view-fans");
  return fanOf(db, artistId, fanId);
}

async function fanOf(db: Pick<Db, "select">, artistId: string, fanId: string) {
  if (!isUuid(fanId)) throw new WorkspaceError("fan-not-found");
  const [fan] = await db.select().from(fans).where(and(eq(fans.id, fanId), eq(fans.artistId, artistId)));
  if (!fan) throw new WorkspaceError("fan-not-found");
  return fan;
}

/**
 * Everything held about one Fan, as JSON they can be sent (a subject access
 * request): their account and consent record, Fan stories with photo
 * descriptions, and when they invited friends (not the friends' addresses,
 * which are other people's data). Recorded as a request.
 */
export async function exportFanData(db: Db, actor: Actor, artistId: string, fanId: string) {
  await requireOnArtist(db, actor, artistId, "view-fans");
  const fan = await fanOf(db, artistId, fanId);
  const [[artist], stories, photos, invites, sessions] = await Promise.all([
    db.select({ name: artists.name }).from(artists).where(eq(artists.id, artistId)),
    db
      .select({ id: fanStories.id, title: fanStories.title, body: fanStories.body, authorName: fanStories.authorName, status: fanStories.status, sentAt: fanStories.createdAt, gigVenue: gigs.venue, gigDate: gigs.date })
      .from(fanStories)
      .leftJoin(gigs, eq(gigs.id, fanStories.gigId))
      .where(eq(fanStories.fanId, fan.id))
      .orderBy(asc(fanStories.createdAt)),
    db
      .select({ storyId: fanStoryPhotos.storyId, altText: fanStoryPhotos.altText })
      .from(fanStoryPhotos)
      .innerJoin(fanStories, eq(fanStories.id, fanStoryPhotos.storyId))
      .where(eq(fanStories.fanId, fan.id))
      .orderBy(asc(fanStoryPhotos.position)),
    db.select({ sentAt: fanInvites.createdAt }).from(fanInvites).where(eq(fanInvites.fanId, fan.id)).orderBy(asc(fanInvites.createdAt)),
    db.select({ count: sql<number>`count(*)::int` }).from(fanSessions).where(eq(fanSessions.fanId, fan.id)),
  ]);
  const data = {
    fanClub: `${artist?.name ?? ""} fan club`,
    exportedAt: new Date().toISOString(),
    account: {
      email: fan.email,
      memberNumber: fan.memberNumber,
      joined: iso(fan.createdAt),
      lastSignedIn: iso(fan.lastSignedInAt),
      signedInDevices: sessions[0]?.count ?? 0,
    },
    emailSignUp: { agreed: fan.newsletterOptIn, agreedAt: iso(fan.newsletterConsentAt) },
    fanStories: stories.map((story) => ({
      title: story.title,
      nameShown: story.authorName,
      story: story.body,
      status: story.status,
      sentAt: iso(story.sentAt),
      gig: story.gigVenue ? { venue: story.gigVenue, date: story.gigDate } : null,
      photoDescriptions: photos.filter((photo) => photo.storyId === story.id).map((photo) => photo.altText),
    })),
    invitationsSent: invites.map((invite) => iso(invite.sentAt)),
  };
  await recordRequest(db, actor, artistId, "fan-export", { memberNumber: fan.memberNumber });
  return { fan, json: JSON.stringify(data, null, 2) };
}

/**
 * Delete a Fan and their personal data: the account and sessions, their Fan
 * stories and photo files, the invitations they sent, invitations and
 * sign-in links sent to their address. Fans they invited stay, no longer
 * linked to them. Recorded as a request, by member number only.
 */
export async function deleteFan(db: Db, actor: Actor, artistId: string, fanId: string, options: Options = {}) {
  await requireOnArtist(db, actor, artistId, "view-fans");
  const fan = await fanOf(db, artistId, fanId);
  const photos = await db
    .select({ id: fanStoryPhotos.id })
    .from(fanStoryPhotos)
    .innerJoin(fanStories, eq(fanStories.id, fanStoryPhotos.storyId))
    .where(eq(fanStories.fanId, fan.id));
  await db.transaction(async (tx) => {
    // Sessions, stories (and their photo rows) and invitations sent go with the account (cascade).
    await tx.delete(fans).where(eq(fans.id, fan.id));
    await tx.delete(fanSignInLinks).where(and(eq(fanSignInLinks.artistId, artistId), eq(fanSignInLinks.email, fan.email)));
    await tx.delete(fanInvites).where(and(eq(fanInvites.artistId, artistId), eq(fanInvites.email, fan.email)));
    await recordRequest(tx, actor, artistId, "fan-deletion", { memberNumber: fan.memberNumber });
  });
  const storage = options.storage ?? mediaStorage();
  for (const photo of photos) await storage.deleteFolder(mediaKeys.folder(artistId, photo.id));
  return { memberNumber: fan.memberNumber };
}

/** The Artist's Fan data requests, newest first, with who carried each out. */
export async function listFanDataRequests(db: Db, actor: Actor, artistId: string) {
  await requireOnArtist(db, actor, artistId, "view-fans");
  return db
    .select({ id: fanDataRequests.id, kind: fanDataRequests.kind, memberNumber: fanDataRequests.memberNumber, fanCount: fanDataRequests.fanCount, staffName: staff.name, createdAt: fanDataRequests.createdAt })
    .from(fanDataRequests)
    .leftJoin(staff, eq(staff.id, fanDataRequests.staffId))
    .where(eq(fanDataRequests.artistId, artistId))
    .orderBy(desc(fanDataRequests.createdAt))
    .limit(100);
}
