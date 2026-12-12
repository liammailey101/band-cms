import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import { setLogSink } from "../observability/log";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { artistRoles, fanDataRequests, fanInvites, fanSessions, fanSignInLinks, fanStories, fanStoryPhotos, fans, sites } from "../db/schema";
import type { Email, Mailer } from "../email/mailer";
import { diskStorage, type MediaStorage } from "../media/storage";
import { deleteFan, exportFanData, exportFanList, listFanDataRequests } from "./fan-data";
import { inviteFriend } from "./fan-invites";
import { findSignedInFan, redeemFanSignInLink, requestFanSignInLink, type FanSite } from "./fan-sign-in";
import { submitFanStory } from "./fan-stories";

const db = useTestDb({ beforeEach, afterAll });
const origin = "https://undertones.bandcms.test";
let storage: MediaStorage;
let workspaceId: string;
let site: FanSite;
let otherSite: FanSite;

function recordingMailer() {
  const sent: Email[] = [];
  const mailer: Mailer = { send: async (email) => void sent.push(email) };
  return { mailer, sent };
}

async function siteFor(name: string, subdomain: string) {
  const artist = await givenArtist(db, { workspaceId, name });
  const [row] = await db.insert(sites).values({ artistId: artist.id, name, subdomain }).returning();
  return { id: row.id, artistId: artist.id };
}

async function join(on: FanSite, email: string, optIn = false) {
  const { mailer, sent } = recordingMailer();
  await requestFanSignInLink(db, mailer, { site: on, siteOrigin: origin, email, optIn, returnPath: "/" });
  const session = await redeemFanSignInLink(db, { site: on, token: new URL(sent[0].link).searchParams.get("token")! });
  return (await findSignedInFan(db, { artistId: on.artistId, sessionToken: session!.sessionToken }))!;
}

beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-fan-data-")));
  workspaceId = (await givenWorkspace(db)).id;
  site = await siteFor("The Undertones", "undertones");
  otherSite = await siteFor("Other Band", "other");
});

describe("exporting the Fan list", () => {
  it("gives every Fan of the Artist with their consent record as CSV, makes formulas harmless, and records the request", async () => {
    const owner = await givenStaff(db, { workspaceId, email: "owner@example.com", isOwner: true });
    const first = await join(site, "first@example.com", true);
    const invitee = await join(site, "=cmd@example.com");
    await join(otherSite, "elsewhere@example.com");
    await db.update(fans).set({ invitedByFanId: first.id }).where(eqId(invitee.id));

    const csv = await exportFanList(db, owner, site.artistId);
    const lines = csv.trim().split("\r\n");
    expect(lines[0]).toBe('"Member number","Email","Joined","Last signed in","Email sign-up","Email sign-up agreed","Invited by member number"');
    expect(lines).toHaveLength(3);
    expect(lines[1]).toMatch(/^"1","first@example\.com","[^"]+","[^"]+","Yes","\d{4}-[^"]+",""$/);
    expect(lines[2]).toMatch(/^"2","'=cmd@example\.com",.*"No","","1"$/);
    expect(csv).not.toContain("elsewhere");

    const requests = (await listFanDataRequests(db, owner, site.artistId)).items;
    expect(requests).toMatchObject([{ kind: "list-export", fanCount: 2, memberNumber: null }]);
  });

  it("can give only the ticked Fans, recording how many", async () => {
    const owner = await givenStaff(db, { workspaceId, email: "owner@example.com", isOwner: true });
    const first = await join(site, "first@example.com", true);
    await join(site, "second@example.com");
    const elsewhere = await join(otherSite, "elsewhere@example.com");

    const csv = await exportFanList(db, owner, site.artistId, { fanIds: [first.id, elsewhere.id] });

    const lines = csv.trim().split("\r\n");
    expect(lines).toHaveLength(2);
    expect(lines[1]).toContain("first@example.com");
    expect((await listFanDataRequests(db, owner, site.artistId)).items).toMatchObject([{ kind: "list-export", fanCount: 1 }]);
  });

  it("is refused to Designers", async () => {
    const designer = await givenStaff(db, { workspaceId, email: "designer@example.com" });
    await db.insert(artistRoles).values({ artistId: site.artistId, staffId: designer.id, role: "designer" });
    await expect(exportFanList(db, designer, site.artistId)).rejects.toMatchObject({ code: "not-permitted" });
    expect(await db.select().from(fanDataRequests)).toEqual([]);
  });
});

describe("one Fan's data", () => {
  it("exports their account, consent, stories and invitation dates, without friends' addresses", async () => {
    const owner = await givenStaff(db, { workspaceId, email: "owner@example.com", isOwner: true });
    const fan = await join(site, "fan@example.com", true);
    await submitFanStory(db, { site, fan, story: { authorName: "Sam", title: "First gig", body: "Loud.", gigId: "", photos: [] } }, { storage });
    await inviteFriend(db, recordingMailer().mailer, { site, siteOrigin: origin, fan, email: "friend@example.com", signUpPath: "/" });

    const { json } = await exportFanData(db, owner, site.artistId, fan.id);
    const data = JSON.parse(json);
    expect(data).toMatchObject({
      fanClub: "The Undertones fan club",
      account: { email: "fan@example.com", memberNumber: 1, invitedByMemberNumber: null, signedInDevices: [{ signedInAt: expect.any(String) }] },
      emailSignUp: { agreed: true },
      fanStories: [{ title: "First gig", nameShown: "Sam", story: "Loud.", status: "pending", decidedAt: null, site: "The Undertones" }],
    });
    expect(data.invitationsSent).toHaveLength(1);
    expect(json).not.toContain("friend@example.com");
    expect((await listFanDataRequests(db, owner, site.artistId)).items).toMatchObject([{ kind: "fan-export", memberNumber: 1 }]);
    // Another Artist's Fan is not found through this one.
    await expect(exportFanData(db, owner, otherSite.artistId, fan.id)).rejects.toMatchObject({ code: "fan-not-found" });
  });

  it("deletes a Fan with their sessions, stories, photo files, invitations and sign-in links, and keeps only a record by member number", async () => {
    const owner = await givenStaff(db, { workspaceId, email: "owner@example.com", isOwner: true });
    const fan = await join(site, "fan@example.com");
    const friend = await join(site, "friend@example.com");
    await db.update(fans).set({ invitedByFanId: fan.id }).where(eqId(friend.id));
    const bytes = await sharp({ create: { width: 400, height: 300, channels: 3, background: "#123456" } }).jpeg().toBuffer();
    const story = await submitFanStory(
      db,
      { site, fan, story: { authorName: "Sam", title: "Gig", body: "Great.", gigId: "", photos: [{ file: new File([new Uint8Array(bytes)], "a.jpg"), altText: "Crowd" }] } },
      { storage },
    );
    expect(story.ok).toBe(true);
    const [photoRow] = await db.select().from(fanStoryPhotos);
    await inviteFriend(db, recordingMailer().mailer, { site, siteOrigin: origin, fan: friend, email: "fan@example.com", signUpPath: "/" }).catch(() => "invalid");
    await requestFanSignInLink(db, recordingMailer().mailer, { site, siteOrigin: origin, email: "fan@example.com", optIn: false, returnPath: "/" });

    expect(await deleteFan(db, owner, site.artistId, fan.id, { storage })).toEqual({ memberNumber: 1 });

    expect(await db.select().from(fans)).toHaveLength(1);
    expect((await db.select().from(fans))[0]).toMatchObject({ email: "friend@example.com", invitedByFanId: null });
    expect(await db.select().from(fanSessions)).toHaveLength(1);
    expect(await db.select().from(fanStories)).toEqual([]);
    expect((await db.select().from(fanInvites)).filter((i) => i.email === "fan@example.com")).toEqual([]);
    expect((await db.select().from(fanSignInLinks)).filter((l) => l.email === "fan@example.com")).toEqual([]);
    expect(await storage.get(`${site.artistId}/${photoRow.id}/w400.webp`)).toBeNull();
    const requests = await db.select().from(fanDataRequests);
    expect(requests).toMatchObject([{ kind: "fan-deletion", memberNumber: 1 }]);
    expect(JSON.stringify(requests)).not.toContain("fan@example.com");

    // Their number is never given to the next Fan.
    expect((await join(site, "new@example.com")).memberNumber).toBe(3);
  });

  it("still deletes the Fan when a photo file can't be removed, and logs the folder left behind", async () => {
    const owner = await givenStaff(db, { workspaceId, email: "owner@example.com", isOwner: true });
    const fan = await join(site, "fan@example.com");
    const bytes = await sharp({ create: { width: 400, height: 300, channels: 3, background: "#123456" } }).jpeg().toBuffer();
    await submitFanStory(
      db,
      { site, fan, story: { authorName: "Sam", title: "Gig", body: "Great.", gigId: "", photos: [{ file: new File([new Uint8Array(bytes)], "a.jpg"), altText: "Crowd" }] } },
      { storage },
    );
    const [photoRow] = await db.select().from(fanStoryPhotos);
    const lines: string[] = [];
    setLogSink((line) => lines.push(line));
    try {
      const broken = { ...storage, deleteFolder: async () => Promise.reject(new Error("disk gone")) };
      expect(await deleteFan(db, owner, site.artistId, fan.id, { storage: broken })).toEqual({ memberNumber: 1 });
    } finally {
      setLogSink(null);
    }
    expect(await db.select().from(fans)).toEqual([]);
    const events = lines.map((line) => JSON.parse(line));
    expect(events).toContainEqual(expect.objectContaining({ event: "fan.data_request", kind: "fan-deletion", photos: 1 }));
    expect(events).toContainEqual(expect.objectContaining({ event: "fan.deletion.files_left", level: "error", photoId: photoRow.id }));
    expect(lines.join("")).not.toContain("fan@example.com");
  });
});

function eqId(id: string) {
  return eq(fans.id, id);
}
