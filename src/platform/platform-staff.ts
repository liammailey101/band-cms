import { asc, count, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { platformPasskeys, platformSessions, platformStaff, type PlatformRole } from "../db/schema";
import { isUuid } from "../admin/uuid";
import { log } from "../observability/log";
import { PlatformError } from "./platform-error";
import { recordPlatformChange, type PlatformActor } from "./platform-log";
import { normalisePlatformEmail, type SignedInPlatformStaff } from "./sign-in";

/**
 * Platform staff (CONTEXT.md): the first Platform owner comes from a script at
 * deploy; after that only Platform owners add, change and remove them.
 */

export const PLATFORM_ROLES: PlatformRole[] = ["owner", "support"];
export const PLATFORM_ROLE_NAMES: Record<PlatformRole, string> = { owner: "Platform owner", support: "Platform support" };

export const SECOND_STEP_NAMES = { authenticator: "Authenticator app", passkey: "Passkey" } as const;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

function checkedDetails(input: { email: string; name: string; role: string }) {
  const email = normalisePlatformEmail(input.email);
  const name = input.name.trim();
  if (!EMAIL.test(email) || email.length > 254) throw new PlatformError("email-invalid", "email");
  if (!name) throw new PlatformError("name-missing", "name");
  if (name.length > 200) throw new PlatformError("name-too-long", "name");
  if (!PLATFORM_ROLES.includes(input.role as PlatformRole)) throw new PlatformError("role-invalid", "role");
  return { email, name, role: input.role as PlatformRole };
}

/**
 * Add a Platform staff member: by the deploy script for the first Platform
 * owner (and test set-up), or by a Platform owner. Logged in the Platform log.
 */
export async function addPlatformStaff(db: Db, input: { email: string; name: string; role: string }, actor: PlatformActor = { script: "npm run platform:add-owner" }) {
  const details = checkedDetails(input);
  return db.transaction(async (tx) => {
    const [added] = await tx.insert(platformStaff).values(details).onConflictDoNothing().returning();
    if (!added) throw new PlatformError("email-taken", "email");
    await recordPlatformChange(tx, {
      actor,
      kind: "staff.added",
      summary: `Added ${added.name} (${added.email}) as ${PLATFORM_ROLE_NAMES[added.role]}`,
      details: { platformStaffId: added.id, role: added.role },
    });
    log.info("platform.staff.added", { platformStaffId: added.id, role: added.role });
    return added;
  });
}

const by = (actor: SignedInPlatformStaff): PlatformActor => ({ id: actor.id, name: actor.name });

export function requirePlatformOwner(actor: SignedInPlatformStaff) {
  if (actor.role !== "owner") throw new PlatformError("not-found");
}

/** Everyone who can sign in to the Platform admin, owners first, with whether each has a second step set up. */
export async function listPlatformStaff(db: Db) {
  const rows = await db
    .select({
      id: platformStaff.id,
      email: platformStaff.email,
      name: platformStaff.name,
      role: platformStaff.role,
      hasAuthenticator: platformStaff.totpSecret,
      createdAt: platformStaff.createdAt,
    })
    .from(platformStaff)
    .orderBy(asc(platformStaff.role), asc(platformStaff.name));
  const passkeys = await db.select({ staffId: platformPasskeys.staffId, n: count() }).from(platformPasskeys).groupBy(platformPasskeys.staffId);
  const passkeysBy = new Map(passkeys.map((p) => [p.staffId, p.n]));
  return rows.map(({ hasAuthenticator, ...row }) => ({
    ...row,
    secondStep: hasAuthenticator !== null ? ("authenticator" as const) : (passkeysBy.get(row.id) ?? 0) > 0 ? ("passkey" as const) : null,
  }));
}

/** One Platform staff member, as the list shows them; null for an unknown id. */
export async function findPlatformStaffMember(db: Db, staffId: string) {
  if (!isUuid(staffId)) return null;
  return (await listPlatformStaff(db)).find((s) => s.id === staffId) ?? null;
}

/**
 * Someone other than the acting Platform owner, inside a transaction. Every
 * owner's row is locked first, and the actor must still be an owner, so two
 * owners demoting or removing each other at once can't leave none.
 */
async function otherStaff(tx: Tx, actor: SignedInPlatformStaff, staffId: string) {
  requirePlatformOwner(actor);
  if (staffId === actor.id) throw new PlatformError("own-account");
  if (!isUuid(staffId)) throw new PlatformError("not-found");
  const owners = await tx.select({ id: platformStaff.id }).from(platformStaff).where(eq(platformStaff.role, "owner")).orderBy(asc(platformStaff.id)).for("update");
  if (!owners.some((o) => o.id === actor.id)) throw new PlatformError("not-found");
  const [found] = await tx.select().from(platformStaff).where(eq(platformStaff.id, staffId)).for("update");
  if (!found) throw new PlatformError("not-found");
  return found;
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** A Platform owner adds Platform staff. */
export async function addPlatformStaffAs(db: Db, actor: SignedInPlatformStaff, input: { email: string; name: string; role: string }) {
  requirePlatformOwner(actor);
  return addPlatformStaff(db, input, by(actor));
}

/** A Platform owner changes someone else's role. There is always at least one Platform owner. */
export async function changePlatformRole(db: Db, actor: SignedInPlatformStaff, staffId: string, role: string) {
  if (!PLATFORM_ROLES.includes(role as PlatformRole)) throw new PlatformError("role-invalid", "role");
  return db.transaction(async (tx) => {
    const found = await otherStaff(tx, actor, staffId);
    if (found.role === role) return found;
    await tx.update(platformStaff).set({ role: role as PlatformRole }).where(eq(platformStaff.id, staffId));
    await recordPlatformChange(tx, {
      actor: by(actor),
      kind: "staff.role_changed",
      summary: `Made ${found.name} ${PLATFORM_ROLE_NAMES[role as PlatformRole]} (was ${PLATFORM_ROLE_NAMES[found.role]})`,
      details: { platformStaffId: staffId, from: found.role, to: role },
    });
    // Owners stay at least one: the actor is a locked, current owner and isn't this person.
    log.info("platform.staff.role_changed", { platformStaffId: staffId, role });
    return { ...found, role: role as PlatformRole };
  });
}

/** A Platform owner removes someone else: their sessions and second steps go with them. */
export async function removePlatformStaff(db: Db, actor: SignedInPlatformStaff, staffId: string) {
  return db.transaction(async (tx) => {
    const found = await otherStaff(tx, actor, staffId);
    await tx.delete(platformStaff).where(eq(platformStaff.id, staffId));
    await recordPlatformChange(tx, {
      actor: by(actor),
      kind: "staff.removed",
      summary: `Removed ${found.name} (${found.email}), ${PLATFORM_ROLE_NAMES[found.role]}`,
      details: { platformStaffId: staffId },
    });
    log.info("platform.staff.removed", { platformStaffId: staffId });
    return found;
  });
}

/**
 * A Platform owner clears someone's second step (a lost phone or passkey):
 * their sessions end, and they set up a new one the next time they sign in.
 */
export async function resetSecondStep(db: Db, actor: SignedInPlatformStaff, staffId: string) {
  return db.transaction(async (tx) => {
    const found = await otherStaff(tx, actor, staffId);
    await tx.update(platformStaff).set({ totpSecret: null, totpLastStep: null }).where(eq(platformStaff.id, staffId));
    await tx.delete(platformPasskeys).where(eq(platformPasskeys.staffId, staffId));
    await tx.delete(platformSessions).where(eq(platformSessions.staffId, staffId));
    await recordPlatformChange(tx, { actor: by(actor), kind: "staff.second_step_reset", summary: `Reset ${found.name}'s second step`, details: { platformStaffId: staffId } });
    log.info("platform.staff.second_step_reset", { platformStaffId: staffId });
    return found;
  });
}
