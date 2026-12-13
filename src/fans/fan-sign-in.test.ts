import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { and, eq } from "drizzle-orm";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { analyticsActions, artistRoles, fans, sites } from "../db/schema";
import type { Email, Mailer } from "../email/mailer";
import {
  endFanSession,
  FAN_LINK_LIFETIME_MS,
  FAN_LINKS_PER_LIFETIME,
  FAN_SESSION_LIFETIME_MS,
  findSignedInFan,
  isEmailAddress,
  listFans,
  redeemFanSignInLink,
  requestFanSignInLink,
  safeReturnPath,
  withFanNotice,
  type FanSite,
} from "./fan-sign-in";

const db = useTestDb({ beforeEach, afterAll });

function recordingMailer() {
  const sent: Email[] = [];
  const mailer: Mailer = { send: async (email) => void sent.push(email) };
  return { mailer, sent };
}

async function givenArtistWithSites(workspaceId: string, name: string, subdomains: string[]) {
  const artist = await givenArtist(db, { workspaceId, name });
  const made: FanSite[] = [];
  for (const subdomain of subdomains) {
    const [site] = await db.insert(sites).values({ artistId: artist.id, name: subdomain, subdomain }).returning();
    made.push({ id: site.id, artistId: artist.id });
  }
  return { artist, sites: made };
}

/** Ask for a link on a Site and return its token. */
async function tokenFor(site: FanSite, email: string, options: { optIn?: boolean; returnPath?: string; now?: Date } = {}) {
  const { mailer, sent } = recordingMailer();
  await requestFanSignInLink(db, mailer, {
    site,
    siteOrigin: "https://undertones.bandcms.test",
    email,
    optIn: options.optIn ?? false,
    returnPath: options.returnPath ?? "/fan-club",
    now: options.now,
  });
  expect(sent).toHaveLength(1);
  return new URL(sent[0].link).searchParams.get("token") ?? "";
}

let workspaceId: string;
beforeEach(async () => {
  workspaceId = (await givenWorkspace(db)).id;
});


/** Site analytics' action counts for a Site (#190). */
async function actionCount(siteId: string, action: string) {
  const rows = await db.select({ count: analyticsActions.count }).from(analyticsActions).where(and(eq(analyticsActions.siteId, siteId), eq(analyticsActions.action, action)));
  return rows.reduce((sum, row) => sum + row.count, 0);
}

describe("Site analytics of the Fan club (#190)", () => {
  it("counts a join once, on a Plus Site only, and not later sign-ins", async () => {
    const { sites: [plus, standard] } = await givenArtistWithSites(workspaceId, "The Undertones", ["undertones", "standard"]);
    await db.update(sites).set({ plan: "plus" }).where(eq(sites.id, plus.id));
    await redeemFanSignInLink(db, { site: plus, token: await tokenFor(plus, "fan@example.com") });
    await redeemFanSignInLink(db, { site: plus, token: await tokenFor(plus, "fan@example.com") });
    await redeemFanSignInLink(db, { site: standard, token: await tokenFor(standard, "other@example.com") });
    expect(await actionCount(plus.id, "fan-club-join")).toBe(1);
    expect(await actionCount(standard.id, "fan-club-join")).toBe(0);
  });
});

describe("joining the Fan club", () => {
  it("emails a link to the Site's own verify page, naming the Artist", async () => {
    const { sites: [site] } = await givenArtistWithSites(workspaceId, "The Undertones", ["undertones"]);
    const { mailer, sent } = recordingMailer();
    await requestFanSignInLink(db, mailer, { site, siteOrigin: "https://undertones.bandcms.test", email: " Fan@Example.com ", optIn: false, returnPath: "/" });
    expect(sent[0]).toMatchObject({ kind: "fan-sign-in", to: "fan@example.com", artistName: "The Undertones" });
    expect(sent[0].link).toMatch(/^https:\/\/undertones\.bandcms\.test\/_fans\/verify\?token=[\w-]{40,}$/);
  });

  it("makes the address a Fan only once the link is used, and signs them in", async () => {
    const { sites: [site] } = await givenArtistWithSites(workspaceId, "The Undertones", ["undertones"]);
    const token = await tokenFor(site, "fan@example.com", { returnPath: "/fan-club" });
    expect(await db.select().from(fans)).toHaveLength(0);

    const session = await redeemFanSignInLink(db, { site, token });
    expect(session).toMatchObject({ joined: true, returnPath: "/fan-club" });
    expect(await findSignedInFan(db, { artistId: site.artistId, sessionToken: session!.sessionToken })).toMatchObject({ email: "fan@example.com" });
  });

  it("stores a ticked email opt-in with its consent date, and an unticked one as no consent", async () => {
    const { sites: [site] } = await givenArtistWithSites(workspaceId, "The Undertones", ["undertones"]);
    const now = new Date("2026-12-10T10:00:00Z");
    await redeemFanSignInLink(db, { site, token: await tokenFor(site, "yes@example.com", { optIn: true, now }), now });
    await redeemFanSignInLink(db, { site, token: await tokenFor(site, "no@example.com", { now }), now });

    const rows = await db.select().from(fans);
    expect(rows.find((f) => f.email === "yes@example.com")).toMatchObject({ newsletterOptIn: true, newsletterConsentAt: now });
    expect(rows.find((f) => f.email === "no@example.com")).toMatchObject({ newsletterOptIn: false, newsletterConsentAt: null });
  });

  it("keeps the first consent date when a Fan opts in again, and an unticked box withdraws nothing", async () => {
    const { sites: [site] } = await givenArtistWithSites(workspaceId, "The Undertones", ["undertones"]);
    const first = new Date("2026-12-01T10:00:00Z");
    const later = new Date("2026-12-10T10:00:00Z");
    await redeemFanSignInLink(db, { site, token: await tokenFor(site, "fan@example.com", { optIn: true, now: first }), now: first });
    const again = await redeemFanSignInLink(db, { site, token: await tokenFor(site, "fan@example.com", { optIn: true, now: later }), now: later });
    await redeemFanSignInLink(db, { site, token: await tokenFor(site, "fan@example.com", { now: later }), now: later });

    expect(again?.joined).toBe(false);
    const [fan] = await db.select().from(fans);
    expect(fan).toMatchObject({ newsletterOptIn: true, newsletterConsentAt: first, lastSignedInAt: later });
  });
});

describe("asking for links again and again", () => {
  it("sends at most three working links an hour to one address for one Artist", async () => {
    const { sites: [site] } = await givenArtistWithSites(workspaceId, "The Undertones", ["undertones"]);
    const { mailer, sent } = recordingMailer();
    const ask = (now: Date) =>
      requestFanSignInLink(db, mailer, { site, siteOrigin: "https://undertones.bandcms.test", email: "fan@example.com", optIn: false, returnPath: "/", now });
    const now = new Date("2026-12-10T10:00:00Z");
    for (let i = 0; i < FAN_LINKS_PER_LIFETIME + 2; i++) await ask(now);
    expect(sent).toHaveLength(FAN_LINKS_PER_LIFETIME);
    await ask(new Date(now.getTime() + FAN_LINK_LIFETIME_MS + 1));
    expect(sent).toHaveLength(FAN_LINKS_PER_LIFETIME + 1);
  });
});

describe("using a sign-in link", () => {
  it("works once only", async () => {
    const { sites: [site] } = await givenArtistWithSites(workspaceId, "The Undertones", ["undertones"]);
    const token = await tokenFor(site, "fan@example.com");
    expect(await redeemFanSignInLink(db, { site, token })).not.toBeNull();
    expect(await redeemFanSignInLink(db, { site, token })).toBeNull();
  });

  it("stops working after an hour", async () => {
    const { sites: [site] } = await givenArtistWithSites(workspaceId, "The Undertones", ["undertones"]);
    const now = new Date("2026-12-10T10:00:00Z");
    const token = await tokenFor(site, "fan@example.com", { now });
    expect(await redeemFanSignInLink(db, { site, token, now: new Date(now.getTime() + FAN_LINK_LIFETIME_MS + 1) })).toBeNull();
  });

  it("refuses an unknown or empty token", async () => {
    const { sites: [site] } = await givenArtistWithSites(workspaceId, "The Undertones", ["undertones"]);
    expect(await redeemFanSignInLink(db, { site, token: "" })).toBeNull();
    expect(await redeemFanSignInLink(db, { site, token: "not-a-real-token" })).toBeNull();
  });

  it("works on another Site of the same Artist, but not on another Artist's Site", async () => {
    const undertones = await givenArtistWithSites(workspaceId, "The Undertones", ["undertones", "undertones-archive"]);
    const other = await givenArtistWithSites(workspaceId, "Other Band", ["other"]);
    const token = await tokenFor(undertones.sites[0], "fan@example.com");

    expect(await redeemFanSignInLink(db, { site: other.sites[0], token })).toBeNull();
    expect(await redeemFanSignInLink(db, { site: undertones.sites[1], token })).not.toBeNull();
  });
});

describe("one Fan club per Artist", () => {
  it("lets a Fan who joined on one Site sign in on the Artist's other Sites as the same Fan", async () => {
    const { sites: [main, archive] } = await givenArtistWithSites(workspaceId, "The Undertones", ["undertones", "undertones-archive"]);
    const joined = await redeemFanSignInLink(db, { site: main, token: await tokenFor(main, "fan@example.com") });
    const signedIn = await redeemFanSignInLink(db, { site: archive, token: await tokenFor(archive, "fan@example.com") });
    expect(signedIn).toMatchObject({ joined: false, fanId: joined!.fanId });
  });

  it("makes the same email on another Artist a separate Fan, whose session works only there", async () => {
    const undertones = await givenArtistWithSites(workspaceId, "The Undertones", ["undertones"]);
    const other = await givenArtistWithSites(workspaceId, "Other Band", ["other"]);
    const a = await redeemFanSignInLink(db, { site: undertones.sites[0], token: await tokenFor(undertones.sites[0], "fan@example.com") });
    const b = await redeemFanSignInLink(db, { site: other.sites[0], token: await tokenFor(other.sites[0], "fan@example.com") });

    expect(b).toMatchObject({ joined: true });
    expect(b!.fanId).not.toBe(a!.fanId);
    expect(await findSignedInFan(db, { artistId: other.artist.id, sessionToken: a!.sessionToken })).toBeNull();
  });
});

describe("Fan sessions", () => {
  it("end on sign out, and after their lifetime", async () => {
    const { sites: [site] } = await givenArtistWithSites(workspaceId, "The Undertones", ["undertones"]);
    const now = new Date("2026-12-10T10:00:00Z");
    const session = (await redeemFanSignInLink(db, { site, token: await tokenFor(site, "fan@example.com", { now }), now }))!;
    const later = new Date(now.getTime() + FAN_SESSION_LIFETIME_MS + 1);
    expect(await findSignedInFan(db, { artistId: site.artistId, sessionToken: session.sessionToken, now: later })).toBeNull();

    await endFanSession(db, session.sessionToken);
    expect(await findSignedInFan(db, { artistId: site.artistId, sessionToken: session.sessionToken, now })).toBeNull();
  });
});

describe("listing Fans", () => {
  it("shows owners and Editors the Artist's Fans, newest first, and no one else", async () => {
    const { artist, sites: [site] } = await givenArtistWithSites(workspaceId, "The Undertones", ["undertones"]);
    const other = await givenArtistWithSites(workspaceId, "Other Band", ["other"]);
    await redeemFanSignInLink(db, { site, token: await tokenFor(site, "first@example.com"), now: new Date("2026-12-01T10:00:00Z") });
    await redeemFanSignInLink(db, { site, token: await tokenFor(site, "second@example.com"), now: new Date("2026-12-02T10:00:00Z") });
    await redeemFanSignInLink(db, { site: other.sites[0], token: await tokenFor(other.sites[0], "elsewhere@example.com") });
    await db.update(fans).set({ createdAt: new Date("2026-12-01T10:00:00Z") }).where(eq(fans.email, "first@example.com"));
    await db.update(fans).set({ createdAt: new Date("2026-12-02T10:00:00Z") }).where(eq(fans.email, "second@example.com"));

    const owner = await givenStaff(db, { workspaceId, email: "owner@example.com", isOwner: true });
    const editor = await givenStaff(db, { workspaceId, email: "editor@example.com" });
    const designer = await givenStaff(db, { workspaceId, email: "designer@example.com" });
    await db.insert(artistRoles).values([
      { artistId: artist.id, staffId: editor.id, role: "editor" },
      { artistId: artist.id, staffId: designer.id, role: "designer" },
    ]);

    const listed = await listFans(db, owner, artist.id);
    expect(listed.artist.name).toBe("The Undertones");
    expect(listed.fans.items.map((f) => f.email)).toEqual(["second@example.com", "first@example.com"]);
    expect((await listFans(db, editor, artist.id)).fans.items).toHaveLength(2);
    await expect(listFans(db, designer, artist.id)).rejects.toMatchObject({ code: "not-permitted" });
  });
});

describe("addresses", () => {
  it("checks email addresses before sending", () => {
    expect(isEmailAddress("fan@example.com")).toBe(true);
    expect(isEmailAddress("not an email")).toBe(false);
    expect(isEmailAddress("")).toBe(false);
  });

  it("only sends Fans back to this Site's own paths", () => {
    expect(safeReturnPath("/news?page=2")).toBe("/news?page=2");
    expect(safeReturnPath("//evil.example")).toBe("/");
    expect(safeReturnPath("/\\evil.example")).toBe("/");
    expect(safeReturnPath("https://evil.example")).toBe("/");
    // Dot segments that normalise into another site's address.
    expect(safeReturnPath("/.//evil.example")).toBe("/");
    expect(safeReturnPath("/a/..//evil.example")).toBe("/");
    expect(safeReturnPath("/%2e//evil.example")).toBe("/");
    expect(withFanNotice("/.//evil.example", "sent")).toBe("/?fan=sent");
  });

  it("adds a notice to a path, replacing any earlier one", () => {
    expect(withFanNotice("/fan-club", "sent")).toBe("/fan-club?fan=sent");
    expect(withFanNotice("/gigs?year=1979&fan=sent", "signed-in")).toBe("/gigs?year=1979&fan=signed-in");
    expect(withFanNotice("//evil.example", "sent")).toBe("/?fan=sent");
  });
});
