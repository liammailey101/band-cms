import { and, asc, desc, eq, inArray } from "drizzle-orm";
import { countRows, fetchPage, limited, type PageRequest } from "@/db/paging";
import { alias } from "drizzle-orm/pg-core";
import type { Db } from "../db/client";
import { artists, fanDataRequests, fanInvites, fanSessions, fanSignInLinks, fanStories, fanStoryPhotos, fans, gigs, sites, staff, type FanDataRequestKind } from "../db/schema";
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

type RequestDetail = { memberNumber?: number; fanCount?: number; photos?: number };

/** Record one Fan data request; call `logRequest` once it is committed. */
async function recordRequest(db: Pick<Db, "insert">, actor: Actor, artistId: string, kind: FanDataRequestKind, detail: RequestDetail) {
  await db.insert(fanDataRequests).values({ artistId, kind, staffId: actor.id, memberNumber: detail.memberNumber ?? null, fanCount: detail.fanCount ?? null });
}

function logRequest(actor: Actor, artistId: string, kind: FanDataRequestKind, detail: RequestDetail) {
  log.info("fan.data_request", { artistId, staffId: actor.id, kind, memberNumber: detail.memberNumber ?? null, fanCount: detail.fanCount ?? null, photos: detail.photos ?? null });
}

/** A spreadsheet cell: quoted, and with formula characters made harmless so spreadsheets show the text rather than run it. */
function csvCell(value: string | number | null) {
  const text = value === null ? "" : String(value);
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replace(/"/g, '""')}"`;
}

const iso = (date: Date | null) => (date ? date.toISOString() : null);

/** The Artist's Fan list as CSV, with consent records, oldest member first: all of it, or only `fanIds`. Recorded as a request. */
export async function exportFanList(db: Db, actor: Actor, artistId: string, options: { fanIds?: readonly string[] } = {}) {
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
    .where(and(eq(fans.artistId, artistId), options.fanIds ? inArray(fans.id, chosenIds(options.fanIds)) : undefined))
    .orderBy(asc(fans.memberNumber));
  const header = ["Member number", "Email", "Joined", "Last signed in", "Email sign-up", "Email sign-up agreed", "Invited by member number"];
  const lines = rows.map((row) =>
    [row.memberNumber, row.email, iso(row.joined), iso(row.lastSignedIn), row.optIn ? "Yes" : "No", iso(row.consentAt), row.invitedBy].map(csvCell).join(","),
  );
  await recordRequest(db, actor, artistId, "list-export", { fanCount: rows.length });
  logRequest(actor, artistId, "list-export", { fanCount: rows.length });
  return [header.map(csvCell).join(","), ...lines].join("\r\n") + "\r\n";
}

/** Ticked Fan ids that could be real, with one that matches nothing when none could, so the list comes back empty. */
function chosenIds(ids: readonly string[]) {
  const real = ids.filter(isUuid);
  return real.length ? real : ["00000000-0000-0000-0000-000000000000"];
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
  const inviter = alias(fans, "inviter");
  const [[artist], stories, photos, invites, sessions, [invitedBy], pendingLinks] = await Promise.all([
    db.select({ name: artists.name }).from(artists).where(eq(artists.id, artistId)),
    db
      .select({ id: fanStories.id, title: fanStories.title, body: fanStories.body, authorName: fanStories.authorName, status: fanStories.status, sentAt: fanStories.createdAt, decidedAt: fanStories.decidedAt, siteName: sites.name, gigVenue: gigs.venue, gigDate: gigs.date })
      .from(fanStories)
      .leftJoin(gigs, eq(gigs.id, fanStories.gigId))
      .leftJoin(sites, eq(sites.id, fanStories.siteId))
      .where(eq(fanStories.fanId, fan.id))
      .orderBy(asc(fanStories.createdAt)),
    db
      .select({ storyId: fanStoryPhotos.storyId, altText: fanStoryPhotos.altText })
      .from(fanStoryPhotos)
      .innerJoin(fanStories, eq(fanStories.id, fanStoryPhotos.storyId))
      .where(eq(fanStories.fanId, fan.id))
      .orderBy(asc(fanStoryPhotos.position)),
    db.select({ sentAt: fanInvites.createdAt }).from(fanInvites).where(eq(fanInvites.fanId, fan.id)).orderBy(asc(fanInvites.createdAt)),
    db.select({ signedInAt: fanSessions.createdAt, expiresAt: fanSessions.expiresAt }).from(fanSessions).where(eq(fanSessions.fanId, fan.id)).orderBy(asc(fanSessions.createdAt)),
    db.select({ memberNumber: inviter.memberNumber }).from(fans).innerJoin(inviter, eq(inviter.id, fans.invitedByFanId)).where(eq(fans.id, fan.id)),
    db
      .select({ sentAt: fanSignInLinks.createdAt, expiresAt: fanSignInLinks.expiresAt, emailSignUp: fanSignInLinks.optIn, usedAt: fanSignInLinks.usedAt })
      .from(fanSignInLinks)
      .where(and(eq(fanSignInLinks.artistId, artistId), eq(fanSignInLinks.email, fan.email)))
      .orderBy(asc(fanSignInLinks.createdAt)),
  ]);
  const data = {
    fanClub: `${artist?.name ?? ""} fan club`,
    exportedAt: new Date().toISOString(),
    account: {
      email: fan.email,
      memberNumber: fan.memberNumber,
      joined: iso(fan.createdAt),
      lastSignedIn: iso(fan.lastSignedInAt),
      invitedByMemberNumber: invitedBy?.memberNumber ?? null,
      signedInDevices: sessions.map((session) => ({ signedInAt: iso(session.signedInAt), expiresAt: iso(session.expiresAt) })),
    },
    signInLinksSent: pendingLinks.map((link) => ({ sentAt: iso(link.sentAt), expiresAt: iso(link.expiresAt), usedAt: iso(link.usedAt), emailSignUp: link.emailSignUp })),
    emailSignUp: { agreed: fan.newsletterOptIn, agreedAt: iso(fan.newsletterConsentAt) },
    fanStories: stories.map((story) => ({
      title: story.title,
      nameShown: story.authorName,
      story: story.body,
      status: story.status,
      sentAt: iso(story.sentAt),
      decidedAt: iso(story.decidedAt),
      site: story.siteName,
      gig: story.gigVenue ? { venue: story.gigVenue, date: story.gigDate } : null,
      photoDescriptions: photos.filter((photo) => photo.storyId === story.id).map((photo) => photo.altText),
    })),
    invitationsSent: invites.map((invite) => iso(invite.sentAt)),
  };
  await recordRequest(db, actor, artistId, "fan-export", { memberNumber: fan.memberNumber });
  logRequest(actor, artistId, "fan-export", { memberNumber: fan.memberNumber });
  return { fan, json: JSON.stringify(data, null, 2) };
}

/**
 * Delete a Fan and their personal data: the account and sessions, their Fan
 * stories and photo files, the invitations they sent, invitations and
 * sign-in links sent to their address. Fans they invited stay, no longer
 * linked to them. Recorded as a request, by member number only.
 */
export async function deleteFan(db: Db, actor: Actor, artistId: string, fanId: string, options: Options = {}) {
  await requireOnArtist(db, actor, artistId, "delete-fans");
  const fan = await fanOf(db, artistId, fanId);
  const photos = await db.transaction(async (tx) => {
    // Lock the account first so a Fan story sent at the same moment can't slip past the photo list.
    await tx.select({ id: fans.id }).from(fans).where(eq(fans.id, fan.id)).for("update");
    const photoRows = await tx
      .select({ id: fanStoryPhotos.id })
      .from(fanStoryPhotos)
      .innerJoin(fanStories, eq(fanStories.id, fanStoryPhotos.storyId))
      .where(eq(fanStories.fanId, fan.id));
    // Sessions, stories (and their photo rows) and invitations sent go with the account (cascade).
    await tx.delete(fans).where(eq(fans.id, fan.id));
    await tx.delete(fanSignInLinks).where(and(eq(fanSignInLinks.artistId, artistId), eq(fanSignInLinks.email, fan.email)));
    await tx.delete(fanInvites).where(and(eq(fanInvites.artistId, artistId), eq(fanInvites.email, fan.email)));
    await recordRequest(tx, actor, artistId, "fan-deletion", { memberNumber: fan.memberNumber });
    return photoRows;
  });
  logRequest(actor, artistId, "fan-deletion", { memberNumber: fan.memberNumber, photos: photos.length });
  const storage = options.storage ?? mediaStorage();
  for (const photo of photos) {
    try {
      await storage.deleteFolder(mediaKeys.folder(artistId, photo.id));
    } catch (error) {
      log.error("fan.deletion.files_left", error, { artistId, memberNumber: fan.memberNumber, photoId: photo.id });
    }
  }
  return { memberNumber: fan.memberNumber };
}

/** The Artist's Fan data requests, newest first, with who carried each out. */
export async function listFanDataRequests(db: Db, actor: Actor, artistId: string, page?: PageRequest) {
  await requireOnArtist(db, actor, artistId, "view-fans");
  const where = eq(fanDataRequests.artistId, artistId);
  return fetchPage(page, () => countRows(db, fanDataRequests, where), (limit, offset) =>
    limited(
      db
        .select({ id: fanDataRequests.id, kind: fanDataRequests.kind, memberNumber: fanDataRequests.memberNumber, fanCount: fanDataRequests.fanCount, staffName: staff.name, createdAt: fanDataRequests.createdAt })
        .from(fanDataRequests)
        .leftJoin(staff, eq(staff.id, fanDataRequests.staffId))
        .where(where)
        .orderBy(desc(fanDataRequests.createdAt), desc(fanDataRequests.id))
        .$dynamic(),
      limit,
      offset,
    ),
  );
}
