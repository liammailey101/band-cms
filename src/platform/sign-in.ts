import {
  generateAuthenticationOptions,
  generateRegistrationOptions,
  verifyAuthenticationResponse,
  verifyRegistrationResponse,
  type AuthenticationResponseJSON,
  type RegistrationResponseJSON,
} from "@simplewebauthn/server";
import { and, count, eq, gt, isNull, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { platformPasskeys, platformSessions, platformSignInLinks, platformStaff } from "../db/schema";
import type { Mailer } from "../email/mailer";
import { log } from "../observability/log";
import { decryptSecret, encryptSecret } from "../security/secrets";
import { hashToken, newToken } from "../security/tokens";
import { PlatformError } from "./platform-error";
import { matchTotp, newTotpSecret } from "./totp";

/**
 * Signing in to the Platform admin (ADR 0012): an emailed link, then a second
 * step, a passkey or an authenticator-app code. Using the link starts a
 * session at the "second-step" stage, good only for that step. Passing it
 * replaces the session with a signed-in one under a new token, which ends
 * 8 hours later whatever happens.
 */

/** How long an emailed link works for. */
export const PLATFORM_LINK_LIFETIME_MS = 15 * 60 * 1000;
/** How long someone has between using the link and giving their second step. */
export const SECOND_STEP_LIFETIME_MS = 15 * 60 * 1000;
/** How long a Platform admin session lasts. */
export const PLATFORM_SESSION_LIFETIME_MS = 8 * 60 * 60 * 1000;
/** Links one address can be sent in an hour. */
export const PLATFORM_LINKS_PER_HOUR = 5;
/** Wrong codes allowed before the half-finished sign-in ends. */
export const MAX_WRONG_CODES = 5;

/** Where passkeys belong and are used: the Platform admin's host and origin. */
export type RelyingParty = { id: string; origin: string };

export function normalisePlatformEmail(email: string) {
  return email.trim().toLowerCase();
}

/**
 * Email a single-use sign-in link to the Platform staff member with this
 * address. Sends nothing, and says nothing different, when there is none, or
 * when the address has had its links for the hour.
 */
export async function requestPlatformSignInLink(
  db: Db,
  mailer: Mailer,
  input: { email: string; origin: string; now?: Date },
) {
  const now = input.now ?? new Date();
  const [found] = await db
    .select({ id: platformStaff.id, email: platformStaff.email })
    .from(platformStaff)
    .where(eq(platformStaff.email, normalisePlatformEmail(input.email)));
  log.info("platform.sign_in_link.requested", { matched: Boolean(found) });
  if (!found) return;

  const token = await db.transaction(async (tx) => {
    // Lock the account's row so simultaneous requests count one after another.
    await tx.select({ id: platformStaff.id }).from(platformStaff).where(eq(platformStaff.id, found.id)).for("update");
    const [recent] = await tx
      .select({ n: count() })
      .from(platformSignInLinks)
      .where(and(eq(platformSignInLinks.staffId, found.id), gt(platformSignInLinks.createdAt, new Date(now.getTime() - 60 * 60 * 1000))));
    if (recent.n >= PLATFORM_LINKS_PER_HOUR) return null;
    const made = newToken();
    await tx.insert(platformSignInLinks).values({
      staffId: found.id,
      tokenHash: hashToken(made),
      expiresAt: new Date(now.getTime() + PLATFORM_LINK_LIFETIME_MS),
      createdAt: now,
    });
    return made;
  });
  if (!token) {
    log.warn("platform.sign_in_link.limited", { platformStaffId: found.id });
    return;
  }
  await mailer.send({ kind: "platform-sign-in", to: found.email, link: `${input.origin}/sign-in/verify?token=${token}` });
}

/**
 * Use an emailed link. Returns a session at the second-step stage, or null
 * when the link is unknown, expired or already used.
 */
export async function redeemPlatformSignInLink(db: Db, input: { token: string; now?: Date }) {
  const now = input.now ?? new Date();
  if (!input.token) return null;
  const started = await db.transaction(async (tx) => {
    // Claim the link in one statement so two simultaneous uses cannot both win.
    const [claimed] = await tx
      .update(platformSignInLinks)
      .set({ usedAt: now })
      .where(
        and(
          eq(platformSignInLinks.tokenHash, hashToken(input.token)),
          isNull(platformSignInLinks.usedAt),
          gt(platformSignInLinks.expiresAt, now),
        ),
      )
      .returning({ staffId: platformSignInLinks.staffId });
    if (!claimed) return null;
    const sessionToken = newToken();
    const expiresAt = new Date(now.getTime() + SECOND_STEP_LIFETIME_MS);
    await tx.insert(platformSessions).values({ staffId: claimed.staffId, tokenHash: hashToken(sessionToken), stage: "second-step", expiresAt });
    return { sessionToken, expiresAt, staffId: claimed.staffId };
  });
  log.info(started ? "platform.sign_in.link_used" : "platform.sign_in.failed", started ? { platformStaffId: started.staffId } : { reason: "link-used-or-expired" });
  return started && { sessionToken: started.sessionToken, expiresAt: started.expiresAt };
}

/** A live session, at either stage, with its Platform staff member and how many passkeys they have. */
export async function findPlatformSession(db: Db, sessionToken: string, now = new Date()) {
  if (!sessionToken) return null;
  const [found] = await db
    .select({ session: platformSessions, staff: platformStaff })
    .from(platformSessions)
    .innerJoin(platformStaff, eq(platformSessions.staffId, platformStaff.id))
    .where(and(eq(platformSessions.tokenHash, hashToken(sessionToken)), gt(platformSessions.expiresAt, now)));
  if (!found) return null;
  const [passkeys] = await db.select({ n: count() }).from(platformPasskeys).where(eq(platformPasskeys.staffId, found.staff.id));
  return { ...found, passkeyCount: passkeys.n };
}

export type PlatformSession = NonNullable<Awaited<ReturnType<typeof findPlatformSession>>>;

/** The signed-in Platform staff member for a session token: null for a missing, ended or half-finished session. */
export async function findSignedInPlatformStaff(db: Db, sessionToken: string, now = new Date()) {
  const found = await findPlatformSession(db, sessionToken, now);
  return found?.session.stage === "signed-in" ? found.staff : null;
}

export type SignedInPlatformStaff = NonNullable<Awaited<ReturnType<typeof findSignedInPlatformStaff>>>;

/**
 * Whether this person sets up a second step now (they have none yet) or
 * gives one they have. Only someone with no second step may set one up, so
 * an emailed link alone can never add a way in.
 */
export function hasSecondStep(found: PlatformSession) {
  return found.staff.totpSecret !== null || found.passkeyCount > 0;
}

function requireSecondStepStage(found: PlatformSession | null): asserts found is PlatformSession {
  if (!found || found.session.stage !== "second-step") throw new PlatformError("sign-in-ended");
}

/** The authenticator-app secret being set up for this half-finished sign-in, made the first time it is asked for. */
export async function totpSetupSecret(db: Db, found: PlatformSession) {
  requireSecondStepStage(found);
  if (hasSecondStep(found)) throw new PlatformError("sign-in-ended");
  const pending = found.session.pendingTotpSecret && decryptSecret(found.session.pendingTotpSecret);
  if (pending) return pending;
  const secret = newTotpSecret();
  // Only the first of two simultaneous page loads keeps its secret; the other shows that one.
  const [kept] = await db
    .update(platformSessions)
    .set({ pendingTotpSecret: encryptSecret(secret) })
    .where(and(eq(platformSessions.id, found.session.id), isNull(platformSessions.pendingTotpSecret)))
    .returning({ id: platformSessions.id });
  if (kept) return secret;
  const [stored] = await db.select({ pending: platformSessions.pendingTotpSecret }).from(platformSessions).where(eq(platformSessions.id, found.session.id));
  const other = stored?.pending && decryptSecret(stored.pending);
  if (!other) throw new PlatformError("sign-in-ended");
  return other;
}

/**
 * Finish setting up an authenticator app with its first code: the secret is
 * kept on the account and the person is signed in. Returns the new session.
 */
export async function finishTotpSetup(db: Db, found: PlatformSession | null, code: string, now = new Date()) {
  requireSecondStepStage(found);
  if (hasSecondStep(found)) throw new PlatformError("sign-in-ended");
  const secret = found.session.pendingTotpSecret && decryptSecret(found.session.pendingTotpSecret);
  const step = secret ? matchTotp(secret, code, now) : null;
  if (!secret || step === null) return wrongCode(db, found);
  return db.transaction(async (tx) => {
    // Only while the account still has no second step, so two set-ups can't both win.
    const [set] = await tx
      .update(platformStaff)
      .set({ totpSecret: encryptSecret(secret), totpLastStep: step })
      .where(and(eq(platformStaff.id, found.staff.id), isNull(platformStaff.totpSecret)))
      .returning({ id: platformStaff.id });
    if (!set) throw new PlatformError("sign-in-ended");
    log.info("platform.second_step.set_up", { platformStaffId: found.staff.id, method: "authenticator" });
    return completeSignIn(tx, found, now, "authenticator");
  });
}

/** Sign in with a code from the authenticator app set up before. Returns the new session. */
export async function signInWithCode(db: Db, found: PlatformSession | null, code: string, now = new Date()) {
  requireSecondStepStage(found);
  const secret = found.staff.totpSecret && decryptSecret(found.staff.totpSecret);
  const step = secret ? matchTotp(secret, code, now, found.staff.totpLastStep) : null;
  if (step === null) return wrongCode(db, found);
  return db.transaction(async (tx) => {
    // The step moves on in the same statement that checks it, so a code can't be used twice at once.
    const [used] = await tx
      .update(platformStaff)
      .set({ totpLastStep: step })
      .where(and(eq(platformStaff.id, found.staff.id), found.staff.totpLastStep === null ? isNull(platformStaff.totpLastStep) : eq(platformStaff.totpLastStep, found.staff.totpLastStep)))
      .returning({ id: platformStaff.id });
    if (!used) throw new PlatformError("code-wrong");
    return completeSignIn(tx, found, now, "authenticator");
  });
}

/** Count a wrong code; at MAX_WRONG_CODES the half-finished sign-in ends and a new link is needed. */
async function wrongCode(db: Db, found: PlatformSession): Promise<never> {
  const [after] = await db
    .update(platformSessions)
    .set({ failedCodes: sql`${platformSessions.failedCodes} + 1` })
    .where(eq(platformSessions.id, found.session.id))
    .returning({ failedCodes: platformSessions.failedCodes });
  log.warn("platform.second_step.wrong_code", { platformStaffId: found.staff.id, failedCodes: after?.failedCodes ?? null });
  if ((after?.failedCodes ?? MAX_WRONG_CODES) >= MAX_WRONG_CODES) {
    await db.delete(platformSessions).where(eq(platformSessions.id, found.session.id));
    throw new PlatformError("too-many-codes");
  }
  throw new PlatformError("code-wrong");
}

/** What the browser needs to make a passkey for this person; the challenge is kept on the session. */
export async function passkeyRegistrationOptions(db: Db, found: PlatformSession | null, rp: RelyingParty) {
  requireSecondStepStage(found);
  if (hasSecondStep(found)) throw new PlatformError("sign-in-ended");
  const options = await generateRegistrationOptions({
    rpName: "Band CMS Platform",
    rpID: rp.id,
    userName: found.staff.email,
    userDisplayName: found.staff.name,
    userID: new TextEncoder().encode(found.staff.id),
    attestationType: "none",
    authenticatorSelection: { residentKey: "preferred", userVerification: "required" },
  });
  await db.update(platformSessions).set({ challenge: options.challenge }).where(eq(platformSessions.id, found.session.id));
  return options;
}

/** Keep the passkey the browser made and sign in with it. Returns the new session. */
export async function finishPasskeyRegistration(db: Db, found: PlatformSession | null, response: RegistrationResponseJSON, rp: RelyingParty, now = new Date()) {
  requireSecondStepStage(found);
  if (hasSecondStep(found) || !found.session.challenge) throw new PlatformError("sign-in-ended");
  const result = await verifyRegistrationResponse({
    response,
    expectedChallenge: found.session.challenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.id,
    requireUserVerification: true,
  }).catch(() => null);
  if (!result?.verified) throw new PlatformError("passkey-failed");
  const { credential } = result.registrationInfo;
  return db.transaction(async (tx) => {
    // Lock the account's row: only one first passkey may be added for a half-finished sign-in.
    await tx.select({ id: platformStaff.id }).from(platformStaff).where(eq(platformStaff.id, found.staff.id)).for("update");
    const [existing] = await tx.select({ n: count() }).from(platformPasskeys).where(eq(platformPasskeys.staffId, found.staff.id));
    if (existing.n > 0) throw new PlatformError("sign-in-ended");
    await tx.insert(platformPasskeys).values({
      staffId: found.staff.id,
      credentialId: credential.id,
      publicKey: Buffer.from(credential.publicKey).toString("base64url"),
      counter: credential.counter,
      transports: credential.transports ?? [],
    });
    log.info("platform.second_step.set_up", { platformStaffId: found.staff.id, method: "passkey" });
    return completeSignIn(tx, found, now, "passkey");
  });
}

/** What the browser needs to sign in with one of this person's passkeys. */
export async function passkeyAuthenticationOptions(db: Db, found: PlatformSession | null, rp: RelyingParty) {
  requireSecondStepStage(found);
  const passkeys = await db.select().from(platformPasskeys).where(eq(platformPasskeys.staffId, found.staff.id));
  if (passkeys.length === 0) throw new PlatformError("sign-in-ended");
  const options = await generateAuthenticationOptions({
    rpID: rp.id,
    allowCredentials: passkeys.map((p) => ({ id: p.credentialId, transports: p.transports })),
    userVerification: "required",
  });
  await db.update(platformSessions).set({ challenge: options.challenge }).where(eq(platformSessions.id, found.session.id));
  return options;
}

/** Check a passkey's answer and sign in. Returns the new session. */
export async function signInWithPasskey(db: Db, found: PlatformSession | null, response: AuthenticationResponseJSON, rp: RelyingParty, now = new Date()) {
  requireSecondStepStage(found);
  if (!found.session.challenge) throw new PlatformError("passkey-failed");
  const [passkey] = await db
    .select()
    .from(platformPasskeys)
    .where(and(eq(platformPasskeys.staffId, found.staff.id), eq(platformPasskeys.credentialId, response.id)));
  if (!passkey) throw new PlatformError("passkey-failed");
  const result = await verifyAuthenticationResponse({
    response,
    expectedChallenge: found.session.challenge,
    expectedOrigin: rp.origin,
    expectedRPID: rp.id,
    credential: { id: passkey.credentialId, publicKey: Buffer.from(passkey.publicKey, "base64url"), counter: passkey.counter, transports: passkey.transports },
    requireUserVerification: true,
  }).catch(() => null);
  if (!result?.verified) {
    log.warn("platform.second_step.passkey_refused", { platformStaffId: found.staff.id });
    throw new PlatformError("passkey-failed");
  }
  return db.transaction(async (tx) => {
    await tx.update(platformPasskeys).set({ counter: result.authenticationInfo.newCounter }).where(eq(platformPasskeys.id, passkey.id));
    return completeSignIn(tx, found, now, "passkey");
  });
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/**
 * Swap the half-finished session for a signed-in one under a new token, so a
 * token seen before the second step never becomes a signed-in one.
 */
async function completeSignIn(tx: Tx, found: PlatformSession, now: Date, method: "authenticator" | "passkey") {
  const [ended] = await tx
    .delete(platformSessions)
    .where(and(eq(platformSessions.id, found.session.id), eq(platformSessions.stage, "second-step")))
    .returning({ id: platformSessions.id });
  if (!ended) throw new PlatformError("sign-in-ended");
  const sessionToken = newToken();
  const expiresAt = new Date(now.getTime() + PLATFORM_SESSION_LIFETIME_MS);
  await tx.insert(platformSessions).values({ staffId: found.staff.id, tokenHash: hashToken(sessionToken), stage: "signed-in", expiresAt });
  log.info("platform.signed_in", { platformStaffId: found.staff.id, method });
  return { sessionToken, expiresAt };
}

/** Sign out: the session token stops working. */
export async function endPlatformSession(db: Db, sessionToken: string) {
  if (!sessionToken) return;
  const [ended] = await db
    .delete(platformSessions)
    .where(eq(platformSessions.tokenHash, hashToken(sessionToken)))
    .returning({ staffId: platformSessions.staffId });
  if (ended) log.info("platform.signed_out", { platformStaffId: ended.staffId });
}
