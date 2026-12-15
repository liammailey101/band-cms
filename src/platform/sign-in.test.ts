import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { platformStaff } from "../db/schema";
import type { Email, Mailer } from "../email/mailer";
import { decryptSecret } from "../security/secrets";
import { addPlatformStaff } from "./platform-staff";
import {
  endPlatformSession,
  findPlatformSession,
  findSignedInPlatformStaff,
  finishTotpSetup,
  hasSecondStep,
  MAX_WRONG_CODES,
  PLATFORM_LINKS_PER_HOUR,
  PLATFORM_SESSION_LIFETIME_MS,
  passkeyRegistrationOptions,
  redeemPlatformSignInLink,
  requestPlatformSignInLink,
  signInWithCode,
  totpSetupSecret,
} from "./sign-in";
import { totpCode, totpStep } from "./totp";

const TEST_ACTOR = { script: "test set-up" };
const db = useTestDb({ beforeEach, afterAll });
const origin = "https://platform.bandcms.test";
const rp = { id: "platform.bandcms.test", origin };

function recordingMailer() {
  const sent: Email[] = [];
  const mailer: Mailer = { send: async (email) => void sent.push(email) };
  return { mailer, sent };
}

async function linkToken(email: string, now = new Date()) {
  const { mailer, sent } = recordingMailer();
  await requestPlatformSignInLink(db, mailer, { email, origin, now });
  return sent.length ? new URL(sent[0].link).searchParams.get("token")! : null;
}

/** Use a link and return the half-finished session's token. */
async function halfSignedIn(email: string, now = new Date()) {
  const session = await redeemPlatformSignInLink(db, { token: (await linkToken(email, now))!, now });
  return session!.sessionToken;
}

/** Sign in for the first time, setting up an authenticator app; returns its secret and the signed-in token. */
async function firstSignIn(email: string, now = new Date()) {
  const half = await halfSignedIn(email, now);
  const secret = await totpSetupSecret(db, (await findPlatformSession(db, half, now))!);
  const signedIn = await finishTotpSetup(db, await findPlatformSession(db, half, now), totpCode(secret, totpStep(now)), now);
  return { secret, token: signedIn.sessionToken, expiresAt: signedIn.expiresAt };
}

describe("Platform admin sign-in", () => {
  it("emails a link to the Platform admin's own address", async () => {
    await addPlatformStaff(db, { email: "LL@BandCMS.test", name: "LL", role: "owner" }, TEST_ACTOR);
    const { mailer, sent } = recordingMailer();
    await requestPlatformSignInLink(db, mailer, { email: " ll@bandcms.test ", origin });
    expect(sent).toEqual([{ kind: "platform-sign-in", to: "ll@bandcms.test", link: expect.stringMatching(/^https:\/\/platform\.bandcms\.test\/sign-in\/verify\?token=[\w-]{40,}$/) }]);
  });

  it("sends nothing to an address that isn't Platform staff", async () => {
    expect(await linkToken("someone@example.com")).toBeNull();
  });

  it("sends at most five links an hour to one address", async () => {
    await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
    const now = new Date();
    for (let i = 0; i < PLATFORM_LINKS_PER_HOUR; i++) expect(await linkToken("ll@bandcms.test", now)).not.toBeNull();
    expect(await linkToken("ll@bandcms.test", now)).toBeNull();
    expect(await linkToken("ll@bandcms.test", new Date(now.getTime() + 61 * 60 * 1000))).not.toBeNull();
  });

  it("is not signed in by the link alone", async () => {
    await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
    const half = await halfSignedIn("ll@bandcms.test");
    expect(await findSignedInPlatformStaff(db, half)).toBeNull();
    expect((await findPlatformSession(db, half))?.session.stage).toBe("second-step");
  });

  it("uses each link once", async () => {
    await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
    const token = (await linkToken("ll@bandcms.test"))!;
    expect(await redeemPlatformSignInLink(db, { token })).not.toBeNull();
    expect(await redeemPlatformSignInLink(db, { token })).toBeNull();
  });

  it("sets up an authenticator app on first sign-in, then signs in under a new token for 8 hours", async () => {
    await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
    const now = new Date("2026-12-15T10:00:00Z");
    const half = await halfSignedIn("ll@bandcms.test", now);
    const found = (await findPlatformSession(db, half, now))!;
    expect(hasSecondStep(found)).toBe(false);
    const secret = await totpSetupSecret(db, found);
    expect(await totpSetupSecret(db, (await findPlatformSession(db, half, now))!)).toBe(secret);

    const signedIn = await finishTotpSetup(db, await findPlatformSession(db, half, now), totpCode(secret, totpStep(now)), now);
    expect(signedIn.sessionToken).not.toBe(half);
    expect(signedIn.expiresAt.getTime() - now.getTime()).toBe(PLATFORM_SESSION_LIFETIME_MS);
    expect((await findSignedInPlatformStaff(db, signedIn.sessionToken, now))?.email).toBe("ll@bandcms.test");
    expect(await findPlatformSession(db, half, now)).toBeNull();
    const [stored] = await db.select().from(platformStaff);
    expect(decryptSecret(stored.totpSecret!)).toBe(secret);

    // Sessions end after 8 hours.
    expect(await findSignedInPlatformStaff(db, signedIn.sessionToken, new Date(now.getTime() + PLATFORM_SESSION_LIFETIME_MS + 1))).toBeNull();
  });

  it("asks for a code from the app next time, and never takes the same code twice", async () => {
    await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
    const now = new Date("2026-12-15T10:00:00Z");
    const { secret } = await firstSignIn("ll@bandcms.test", now);

    const later = new Date(now.getTime() + 60_000);
    const half = await halfSignedIn("ll@bandcms.test", later);
    const found = (await findPlatformSession(db, half, later))!;
    expect(hasSecondStep(found)).toBe(true);
    // Someone with only the emailed link can't set up a second way in.
    await expect(totpSetupSecret(db, found)).rejects.toMatchObject({ code: "sign-in-ended" });
    await expect(passkeyRegistrationOptions(db, found, rp)).rejects.toMatchObject({ code: "sign-in-ended" });

    const code = totpCode(secret, totpStep(later));
    const signedIn = await signInWithCode(db, found, code, later);
    expect(await findSignedInPlatformStaff(db, signedIn.sessionToken, later)).not.toBeNull();

    const again = await halfSignedIn("ll@bandcms.test", later);
    await expect(signInWithCode(db, await findPlatformSession(db, again, later), code, later)).rejects.toMatchObject({ code: "code-wrong" });
  });

  it("ends the half-finished sign-in after five wrong codes", async () => {
    await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
    await firstSignIn("ll@bandcms.test");
    const half = await halfSignedIn("ll@bandcms.test");
    for (let i = 1; i < MAX_WRONG_CODES; i++) {
      await expect(signInWithCode(db, await findPlatformSession(db, half), "000000")).rejects.toMatchObject({ code: "code-wrong" });
    }
    await expect(signInWithCode(db, await findPlatformSession(db, half), "000000")).rejects.toMatchObject({ code: "too-many-codes" });
    expect(await findPlatformSession(db, half)).toBeNull();
  });

  it("counts wrong codes sent at the same moment", async () => {
    await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
    await firstSignIn("ll@bandcms.test");
    const half = await halfSignedIn("ll@bandcms.test");
    const found = await findPlatformSession(db, half);
    await Promise.allSettled(Array.from({ length: MAX_WRONG_CODES }, () => signInWithCode(db, found, "000000")));
    expect(await findPlatformSession(db, half)).toBeNull();
  });

  it("signs out", async () => {
    await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
    const { token } = await firstSignIn("ll@bandcms.test");
    await endPlatformSession(db, token);
    expect(await findSignedInPlatformStaff(db, token)).toBeNull();
  });

  it("removes nothing when a removed person's old session comes back", async () => {
    const added = await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "owner" }, TEST_ACTOR);
    const { token } = await firstSignIn("ll@bandcms.test");
    await db.delete(platformStaff).where(eq(platformStaff.id, added.id));
    expect(await findSignedInPlatformStaff(db, token)).toBeNull();
  });
});
