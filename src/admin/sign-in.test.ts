import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import type { Mailer, SignInEmail } from "../email/mailer";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { listArtistsWithSites } from "./artists";
import {
  endSession,
  findSignedInStaff,
  redeemSignInLink,
  requestSignInLink,
  SESSION_LIFETIME_MS,
  SIGN_IN_LINK_LIFETIME_MS,
} from "./sign-in";

const db = useTestDb({ beforeEach, afterAll });
const adminOrigin = "https://admin.bandcms.test";

/** A Mailer that keeps what it sends, so tests can follow the link. */
function recordingMailer() {
  const sent: SignInEmail[] = [];
  const mailer: Mailer = { send: async (email) => void sent.push(email) };
  return { mailer, sent };
}

function tokenFrom(email: SignInEmail) {
  const url = new URL(email.link);
  return url.searchParams.get("token") ?? "";
}

async function givenOwner(slug: string, email = "owner@example.com") {
  const workspace = await givenWorkspace(db, { slug, name: `${slug} Management` });
  const person = await givenStaff(db, { workspaceId: workspace.id, email, isOwner: true });
  return { workspace, person };
}

/** Request a link and return its token. */
async function linkTokenFor(workspaceSlug: string, email: string, now = new Date()) {
  const { mailer, sent } = recordingMailer();
  await requestSignInLink(db, mailer, { workspaceSlug, email, adminOrigin, now });
  expect(sent).toHaveLength(1);
  return tokenFrom(sent[0]);
}

describe("requesting a sign-in link", () => {
  it("emails a link to the Workspace's own sign-in address", async () => {
    await givenOwner("midnight-mango");
    const { mailer, sent } = recordingMailer();

    await requestSignInLink(db, mailer, {
      workspaceSlug: "midnight-mango",
      email: "owner@example.com",
      adminOrigin,
    });

    expect(sent).toHaveLength(1);
    expect(sent[0].to).toBe("owner@example.com");
    expect(sent[0].link).toMatch(
      /^https:\/\/admin\.bandcms\.test\/midnight-mango\/sign-in\/verify\?token=[\w-]{40,}$/,
    );
  });

  it("matches the email address whatever its letter case or surrounding spaces", async () => {
    await givenOwner("midnight-mango", "owner@example.com");
    const { mailer, sent } = recordingMailer();

    await requestSignInLink(db, mailer, {
      workspaceSlug: "midnight-mango",
      email: "  Owner@Example.COM ",
      adminOrigin,
    });

    expect(sent).toHaveLength(1);
  });

  it("sends nothing for an email address with no Staff account in that Workspace", async () => {
    await givenOwner("midnight-mango", "owner@example.com");
    await givenOwner("other-mgmt", "someone@example.com");
    const { mailer, sent } = recordingMailer();

    await requestSignInLink(db, mailer, {
      workspaceSlug: "midnight-mango",
      email: "someone@example.com",
      adminOrigin,
    });

    expect(sent).toHaveLength(0);
  });

  it("sends nothing for a Workspace that does not exist", async () => {
    await givenOwner("midnight-mango");
    const { mailer, sent } = recordingMailer();

    await requestSignInLink(db, mailer, {
      workspaceSlug: "nobody",
      email: "owner@example.com",
      adminOrigin,
    });

    expect(sent).toHaveLength(0);
  });
});

describe("using a sign-in link", () => {
  it("signs the Staff member in to their Workspace", async () => {
    const { person, workspace } = await givenOwner("midnight-mango");
    const token = await linkTokenFor("midnight-mango", "owner@example.com");

    const session = await redeemSignInLink(db, { workspaceSlug: "midnight-mango", token });
    expect(session).not.toBeNull();

    const signedIn = await findSignedInStaff(db, {
      workspaceSlug: "midnight-mango",
      sessionToken: session!.sessionToken,
    });
    expect(signedIn?.staff.id).toBe(person.id);
    expect(signedIn?.workspace.id).toBe(workspace.id);
  });

  it("works only once", async () => {
    await givenOwner("midnight-mango");
    const token = await linkTokenFor("midnight-mango", "owner@example.com");

    expect(await redeemSignInLink(db, { workspaceSlug: "midnight-mango", token })).not.toBeNull();
    expect(await redeemSignInLink(db, { workspaceSlug: "midnight-mango", token })).toBeNull();
  });

  it("works only once even when used twice at the same moment", async () => {
    await givenOwner("midnight-mango");
    const token = await linkTokenFor("midnight-mango", "owner@example.com");

    const results = await Promise.all([
      redeemSignInLink(db, { workspaceSlug: "midnight-mango", token }),
      redeemSignInLink(db, { workspaceSlug: "midnight-mango", token }),
    ]);

    expect(results.filter((r) => r !== null)).toHaveLength(1);
  });

  it("stops working once it expires", async () => {
    await givenOwner("midnight-mango");
    const sentAt = new Date("2026-12-10T10:00:00Z");
    const token = await linkTokenFor("midnight-mango", "owner@example.com", sentAt);

    const justAfterExpiry = new Date(sentAt.getTime() + SIGN_IN_LINK_LIFETIME_MS + 1);
    expect(
      await redeemSignInLink(db, { workspaceSlug: "midnight-mango", token, now: justAfterExpiry }),
    ).toBeNull();
  });

  it("still works just before it expires", async () => {
    await givenOwner("midnight-mango");
    const sentAt = new Date("2026-12-10T10:00:00Z");
    const token = await linkTokenFor("midnight-mango", "owner@example.com", sentAt);

    const justBeforeExpiry = new Date(sentAt.getTime() + SIGN_IN_LINK_LIFETIME_MS - 1000);
    expect(
      await redeemSignInLink(db, { workspaceSlug: "midnight-mango", token, now: justBeforeExpiry }),
    ).not.toBeNull();
  });

  it("is rejected when made up", async () => {
    await givenOwner("midnight-mango");

    expect(
      await redeemSignInLink(db, { workspaceSlug: "midnight-mango", token: "not-a-real-token" }),
    ).toBeNull();
    expect(await redeemSignInLink(db, { workspaceSlug: "midnight-mango", token: "" })).toBeNull();
  });

  it("does not work at another Workspace's sign-in address", async () => {
    await givenOwner("midnight-mango");
    await givenOwner("other-mgmt");
    const token = await linkTokenFor("midnight-mango", "owner@example.com");

    expect(await redeemSignInLink(db, { workspaceSlug: "other-mgmt", token })).toBeNull();
  });
});

describe("Workspace isolation", () => {
  it("lets one email address sign in separately to two Workspaces", async () => {
    const a = await givenOwner("midnight-mango", "freelancer@example.com");
    const b = await givenOwner("other-mgmt", "freelancer@example.com");

    const sessionA = await redeemSignInLink(db, {
      workspaceSlug: "midnight-mango",
      token: await linkTokenFor("midnight-mango", "freelancer@example.com"),
    });
    const sessionB = await redeemSignInLink(db, {
      workspaceSlug: "other-mgmt",
      token: await linkTokenFor("other-mgmt", "freelancer@example.com"),
    });

    const inA = await findSignedInStaff(db, {
      workspaceSlug: "midnight-mango",
      sessionToken: sessionA!.sessionToken,
    });
    const inB = await findSignedInStaff(db, {
      workspaceSlug: "other-mgmt",
      sessionToken: sessionB!.sessionToken,
    });
    expect(inA?.staff.id).toBe(a.person.id);
    expect(inB?.staff.id).toBe(b.person.id);
    expect(a.person.id).not.toBe(b.person.id);
  });

  it("shows each Workspace only its own Artists", async () => {
    const a = await givenOwner("midnight-mango", "freelancer@example.com");
    const b = await givenOwner("other-mgmt", "freelancer@example.com");
    await givenArtist(db, { workspaceId: a.workspace.id, name: "The Undertones" });
    await givenArtist(db, { workspaceId: b.workspace.id, name: "Someone Else" });

    const signedInToB = await findSignedInStaff(db, {
      workspaceSlug: "other-mgmt",
      sessionToken: (await redeemSignInLink(db, {
        workspaceSlug: "other-mgmt",
        token: await linkTokenFor("other-mgmt", "freelancer@example.com"),
      }))!.sessionToken,
    });

    const seen = await listArtistsWithSites(db, signedInToB!.workspace.id);
    expect(seen.map((x) => x.name)).toEqual(["Someone Else"]);
  });

  it("does not accept one Workspace's session in another Workspace", async () => {
    await givenOwner("midnight-mango", "freelancer@example.com");
    await givenOwner("other-mgmt", "freelancer@example.com");
    const sessionA = await redeemSignInLink(db, {
      workspaceSlug: "midnight-mango",
      token: await linkTokenFor("midnight-mango", "freelancer@example.com"),
    });

    expect(
      await findSignedInStaff(db, {
        workspaceSlug: "other-mgmt",
        sessionToken: sessionA!.sessionToken,
      }),
    ).toBeNull();
  });
});

describe("sessions", () => {
  async function signIn(now: Date) {
    await givenOwner("midnight-mango");
    const token = await linkTokenFor("midnight-mango", "owner@example.com", now);
    const session = await redeemSignInLink(db, { workspaceSlug: "midnight-mango", token, now });
    return session!;
  }

  it("expire after their lifetime", async () => {
    const signedInAt = new Date("2026-12-10T10:00:00Z");
    const session = await signIn(signedInAt);

    expect(session.expiresAt.getTime()).toBe(signedInAt.getTime() + SESSION_LIFETIME_MS);
    expect(
      await findSignedInStaff(db, {
        workspaceSlug: "midnight-mango",
        sessionToken: session.sessionToken,
        now: new Date(session.expiresAt.getTime() + 1),
      }),
    ).toBeNull();
  });

  it("end on sign-out", async () => {
    const session = await signIn(new Date());

    await endSession(db, session.sessionToken);

    expect(
      await findSignedInStaff(db, {
        workspaceSlug: "midnight-mango",
        sessionToken: session.sessionToken,
      }),
    ).toBeNull();
  });

  it("are not found for a made-up token", async () => {
    await givenOwner("midnight-mango");

    expect(
      await findSignedInStaff(db, { workspaceSlug: "midnight-mango", sessionToken: "made-up" }),
    ).toBeNull();
  });
});
