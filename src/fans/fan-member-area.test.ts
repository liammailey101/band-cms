import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { artistRoles, artists, fans, presaleCodes, sites } from "../db/schema";
import type { Email, Mailer } from "../email/mailer";
import { FAN_INVITE_REPEAT_MS, FAN_INVITES_PER_DAY, inviteFriend } from "./fan-invites";
import { findSignedInFan, redeemFanSignInLink, requestFanSignInLink, type FanSite } from "./fan-sign-in";
import { addPresaleCode, deletePresaleCode, listPresaleCodes, presaleCodesForFans, updatePresaleCode } from "./presale-codes";

const db = useTestDb({ beforeEach, afterAll });
const origin = "https://undertones.bandcms.test";

function recordingMailer() {
  const sent: Email[] = [];
  const mailer: Mailer = { send: async (email) => void sent.push(email) };
  return { mailer, sent };
}

let workspaceId: string;
let site: FanSite;
let otherSite: FanSite;

async function siteFor(name: string, subdomain: string) {
  const artist = await givenArtist(db, { workspaceId, name });
  const [row] = await db.insert(sites).values({ artistId: artist.id, name, subdomain }).returning();
  return { id: row.id, artistId: artist.id };
}

/** Join (or sign in) by emailed link; the signed-in Fan. */
async function join(on: FanSite, email: string) {
  const { mailer, sent } = recordingMailer();
  await requestFanSignInLink(db, mailer, { site: on, siteOrigin: origin, email, optIn: false, returnPath: "/" });
  const session = await redeemFanSignInLink(db, { site: on, token: new URL(sent[0].link).searchParams.get("token")! });
  return (await findSignedInFan(db, { artistId: on.artistId, sessionToken: session!.sessionToken }))!;
}

beforeEach(async () => {
  workspaceId = (await givenWorkspace(db)).id;
  site = await siteFor("The Undertones", "undertones");
  otherSite = await siteFor("Other Band", "other");
});

describe("member numbers", () => {
  it("number each Artist's Fans from 1 as they join, and keep a Fan's number when they sign in again", async () => {
    const first = await join(site, "first@example.com");
    const second = await join(site, "second@example.com");
    const elsewhere = await join(otherSite, "first@example.com");
    const again = await join(site, "first@example.com");
    expect([first.memberNumber, second.memberNumber, elsewhere.memberNumber, again.memberNumber]).toEqual([1, 2, 1, 1]);
  });

  it("stay different when Fans join at the same moment", async () => {
    const joined = await Promise.all(["a", "b", "c", "d", "e"].map((name) => join(site, `${name}@example.com`)));
    expect(new Set(joined.map((fan) => fan.memberNumber)).size).toBe(5);
  });
});

describe("presale codes", () => {
  it("are added, changed and deleted by owners and Editors, and refused to Designers", async () => {
    const owner = await givenStaff(db, { workspaceId, email: "owner@example.com", isOwner: true });
    const designer = await givenStaff(db, { workspaceId, email: "designer@example.com" });
    await db.insert(artistRoles).values({ artistId: site.artistId, staffId: designer.id, role: "designer" });
    const input = { title: "Belfast presale", code: "TEENAGE79", details: "Opens Friday 9am", link: "https://tickets.example/belfast", showUntil: "2026-12-24" };

    const code = await addPresaleCode(db, owner, site.artistId, input);
    await updatePresaleCode(db, owner, site.artistId, code.id, { ...input, code: "KICKS79" });
    expect((await listPresaleCodes(db, owner, site.artistId)).items.map((c) => c.code)).toEqual(["KICKS79"]);
    await expect(addPresaleCode(db, designer, site.artistId, input)).rejects.toMatchObject({ code: "not-permitted" });
    // Artist contributors never manage presale codes, even those who publish without Approval.
    const contributor = await givenStaff(db, { workspaceId, email: "band@example.com" });
    await db.update(artists).set({ contributorsEnabled: true, contributorApproval: false }).where(eq(artists.id, site.artistId));
    await db.insert(artistRoles).values({ artistId: site.artistId, staffId: contributor.id, role: "contributor" });
    await expect(addPresaleCode(db, contributor, site.artistId, input)).rejects.toMatchObject({ code: "not-permitted" });
    await expect(addPresaleCode(db, owner, site.artistId, { ...input, link: "javascript:alert(1)" })).rejects.toMatchObject({ code: "presale-link-invalid" });
    await expect(addPresaleCode(db, owner, site.artistId, { ...input, code: " " })).rejects.toMatchObject({ code: "presale-code-invalid" });
    await expect(addPresaleCode(db, owner, site.artistId, { ...input, title: " ", code: " ", showUntil: "2026-02-30" })).rejects.toMatchObject({
      problems: [
        { field: "title", code: "presale-title-missing" },
        { field: "code", code: "presale-code-invalid" },
        { field: "showUntil", code: "presale-date-invalid" },
      ],
    });
    // Fans need to know when it ends.
    await expect(addPresaleCode(db, owner, site.artistId, { ...input, showUntil: " " })).rejects.toMatchObject({ code: "presale-date-missing", field: "showUntil" });
    // Another Artist's code is not found through this one.
    await expect(deletePresaleCode(db, owner, otherSite.artistId, code.id)).rejects.toMatchObject({ code: "presale-code-not-found" });
    await deletePresaleCode(db, owner, site.artistId, code.id);
    expect((await listPresaleCodes(db, owner, site.artistId)).items).toEqual([]);
  });

  it("show Fans only their own Artist's codes, until the last day", async () => {
    const owner = await givenStaff(db, { workspaceId, email: "owner@example.com", isOwner: true });
    const base = { details: "", link: "" };
    await addPresaleCode(db, owner, site.artistId, { ...base, title: "Ended", code: "OLD", showUntil: "2026-12-09" });
    await addPresaleCode(db, owner, site.artistId, { ...base, title: "Last day today", code: "TODAY", showUntil: "2026-12-10" });
    // Open-ended: added before every code needed a last day.
    await db.insert(presaleCodes).values({ artistId: site.artistId, ...base, title: "Open-ended", code: "ALWAYS", showUntil: null });
    await addPresaleCode(db, owner, otherSite.artistId, { ...base, title: "Other band", code: "OTHER", showUntil: "2026-12-31" });

    const shown = await presaleCodesForFans(db, site.artistId, "2026-12-10");
    expect(shown.map((c) => c.code)).toEqual(["TODAY", "ALWAYS"]);
  });
});

describe("inviting a friend", () => {
  it("emails one address at most once a week per Fan club, whoever invites it", async () => {
    const fan = await join(site, "fan@example.com");
    const another = await join(site, "another@example.com");
    const { mailer, sent } = recordingMailer();
    const now = new Date();
    const invite = (from: typeof fan, at: Date) => inviteFriend(db, mailer, { site, siteOrigin: origin, fan: from, email: "friend@example.com", signUpPath: "/", now: at });
    expect(await invite(fan, now)).toBe("sent");
    expect(await invite(another, now)).toBe("sent");
    expect(sent).toHaveLength(1);
    expect(await invite(another, new Date(now.getTime() + FAN_INVITE_REPEAT_MS + 1000))).toBe("sent");
    expect(sent).toHaveLength(2);
  });

  it("can't pass the daily limit by sending many at once", async () => {
    const fan = await join(site, "fan@example.com");
    const { mailer, sent } = recordingMailer();
    await Promise.all(
      Array.from({ length: FAN_INVITES_PER_DAY + 5 }, (_, i) => inviteFriend(db, mailer, { site, siteOrigin: origin, fan, email: `f${i}@example.com`, signUpPath: "/" })),
    );
    expect(sent).toHaveLength(FAN_INVITES_PER_DAY);
  });

  it("emails the friend a link to the Site's sign-up Page, and records who invited them when they join", async () => {
    const fan = await join(site, "fan@example.com");
    const { mailer, sent } = recordingMailer();
    expect(await inviteFriend(db, mailer, { site, siteOrigin: origin, fan, email: " Friend@Example.com ", signUpPath: "/fan-club" })).toBe("sent");
    expect(sent).toEqual([{ kind: "fan-invite", to: "friend@example.com", artistName: "The Undertones", link: `${origin}/fan-club` }]);

    const friend = await join(site, "friend@example.com");
    const [row] = await db.select().from(fans).where(eq(fans.id, friend.id));
    expect(row.invitedByFanId).toBe(fan.id);
    // Joining another Artist's club isn't from this invitation.
    const elsewhere = await join(otherSite, "friend@example.com");
    const [other] = await db.select().from(fans).where(eq(fans.id, elsewhere.id));
    expect(other.invitedByFanId).toBeNull();
  });

  it("refuses a bad address, the Fan's own, another site's sign-up link, and too many in a day", async () => {
    const fan = await join(site, "fan@example.com");
    const { mailer, sent } = recordingMailer();
    const invite = (email: string, signUpPath = "/fan-club", now?: Date) => inviteFriend(db, mailer, { site, siteOrigin: origin, fan, email, signUpPath, now });

    expect(await invite("not an email")).toBe("invalid");
    expect(await invite("fan@example.com")).toBe("invalid");
    await invite("friend@example.com", "//evil.example");
    expect(sent.at(-1)?.link).toBe(`${origin}/`);
    // Never one of the platform's own addresses, such as a sign-in link of the Fan's own.
    await invite("friend-b@example.com", "/_fans/verify?token=mine");
    expect(sent.at(-1)?.link).toBe(`${origin}/`);
    await invite("friend-c@example.com", "/fan-club?x=1");
    expect(sent.at(-1)?.link).toBe(`${origin}/fan-club`);

    const now = new Date();
    for (let i = 3; i < FAN_INVITES_PER_DAY; i++) expect(await invite(`friend${i}@example.com`, "/", now)).toBe("sent");
    expect(await invite("one-more@example.com", "/", now)).toBe("limit");
    expect(await invite("tomorrow@example.com", "/", new Date(now.getTime() + 25 * 60 * 60 * 1000))).toBe("sent");
  });
});
