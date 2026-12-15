import { and, eq, exists, isNotNull, not } from "drizzle-orm";
import { ADMIN_LABEL, PLATFORM_LABEL } from "../routing/route-request";
import { INVITATION_LINK_LIFETIME_MS } from "../admin/staff";
import { createSignInLink, normaliseEmail, signInLinkUrl } from "../admin/sign-in";
import { isUuid } from "../admin/uuid";
import type { Db } from "../db/client";
import { signInLinks, staff, workspaces } from "../db/schema";
import type { Mailer } from "../email/mailer";
import { log } from "../observability/log";
import { PlatformError } from "./platform-error";
import { recordPlatformChange } from "./platform-log";
import { requirePlatformOwner } from "./platform-staff";
import type { SignedInPlatformStaff } from "./sign-in";

/**
 * New Workspaces (#270): customers join by invitation at launch. A Platform
 * owner creates the Workspace and invites its first Workspace owner, who
 * signs in with the usual emailed link (7 days, like any Staff invitation).
 */

/** How long an invited Workspace has to add payment details, unless all its Sites are free. */
export const PAYMENT_GRACE_DAYS = 30;

const SLUG_PATTERN = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/;
/** Addresses a Workspace can't have: they read as Band CMS's own. */
const DAY_MS = 24 * 60 * 60 * 1000;
const RESERVED_SLUGS = new Set([ADMIN_LABEL, PLATFORM_LABEL, "api", "www", "app", "help", "support", "billing", "sign-in", "band-cms", "bandcms"]);
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** The Workspaces' admin origin beside the Platform admin's: platform.<domain> → admin.<domain>. */
export function adminOriginBeside(platformOrigin: string) {
  const url = new URL(platformOrigin);
  url.hostname = url.hostname.replace(/^platform\./, "admin.");
  return url.origin;
}

/** The Platform admin's origin beside an admin origin: admin.bandcms.com → platform.bandcms.com. */
export function platformOriginBeside(adminOrigin: string) {
  const url = new URL(adminOrigin);
  url.hostname = url.hostname.replace(/^admin\./, "platform.");
  return url.origin;
}

function checkedOwner(input: { ownerEmail: string; ownerName: string }) {
  const email = normaliseEmail(input.ownerEmail);
  if (!EMAIL.test(email) || email.length > 254) throw new PlatformError("email-invalid", "ownerEmail");
  const name = input.ownerName.trim();
  if (name.length > 200) throw new PlatformError("name-too-long", "ownerName");
  return { email, name: name || email };
}

async function sendInvitation(tx: Pick<Db, "insert">, mailer: Mailer, input: { staffId: string; email: string; workspace: { slug: string; name: string }; adminOrigin: string; now: Date }) {
  const token = await createSignInLink(tx, input.staffId, INVITATION_LINK_LIFETIME_MS, input.now);
  await mailer.send({
    kind: "invitation",
    to: input.email,
    workspaceName: input.workspace.name,
    invitedByName: "Band CMS",
    link: signInLinkUrl(input.adminOrigin, input.workspace.slug, token),
  });
}

/**
 * A Platform owner creates a Workspace and invites its first owner. The
 * email goes inside the transaction, so if it can't be sent nothing is left
 * behind. Logged.
 */
export async function createWorkspaceAndInvite(
  db: Db,
  mailer: Mailer,
  actor: SignedInPlatformStaff,
  input: { name: string; slug: string; ownerEmail: string; ownerName: string; adminOrigin: string; now?: Date },
) {
  requirePlatformOwner(actor);
  const now = input.now ?? new Date();
  const name = input.name.trim();
  if (!name) throw new PlatformError("workspace-name-missing", "name");
  if (name.length > 200) throw new PlatformError("name-too-long", "name");
  const slug = input.slug.trim().toLowerCase();
  if (!SLUG_PATTERN.test(slug)) throw new PlatformError("address-invalid", "slug");
  if (RESERVED_SLUGS.has(slug)) throw new PlatformError("address-reserved", "slug");
  const owner = checkedOwner(input);

  const workspace = await db.transaction(async (tx) => {
    const [made] = await tx
      .insert(workspaces)
      .values({ name, slug, paymentDueBy: new Date(now.getTime() + PAYMENT_GRACE_DAYS * DAY_MS) })
      .onConflictDoNothing({ target: workspaces.slug })
      .returning();
    if (!made) throw new PlatformError("address-taken", "slug");
    const [person] = await tx.insert(staff).values({ workspaceId: made.id, email: owner.email, name: owner.name, isOwner: true, platformInvitedAt: now }).returning({ id: staff.id });
    await recordPlatformChange(tx, {
      actor: { id: actor.id, name: actor.name },
      kind: "workspace.created",
      summary: `Created ${made.name} (${made.slug}) and invited ${owner.email} as its owner`,
      workspace: { id: made.id, name: made.name, ownerSummary: `Band CMS created this Workspace and invited ${owner.email} as its owner` },
      details: { slug: made.slug, staffId: person.id },
    });
    await sendInvitation(tx, mailer, { staffId: person.id, email: owner.email, workspace: made, adminOrigin: input.adminOrigin, now });
    return made;
  });
  log.info("platform.workspace.created", { workspaceId: workspace.id });
  return workspace;
}

/** A sign-in link of this Staff member's that has been used. */
const hasSignedIn = (db: Pick<Db, "select">) => exists(db.select({ id: signInLinks.id }).from(signInLinks).where(and(eq(signInLinks.staffId, staff.id), isNotNull(signInLinks.usedAt))));

/** Owners Band CMS invited from the Platform admin who have never signed in: their invitations can be sent again or cancelled. */
export function pendingOwnerInvitations(db: Db, workspaceId: string) {
  return db
    .select({ id: staff.id, name: staff.name, email: staff.email, invitedAt: staff.platformInvitedAt })
    .from(staff)
    .where(and(eq(staff.workspaceId, workspaceId), eq(staff.isOwner, true), isNotNull(staff.platformInvitedAt), not(hasSignedIn(db))))
    .orderBy(staff.createdAt);
}

/**
 * An unused owner invitation, locked: the account's row and its sign-in
 * links, so a link being used at the same moment waits, and then finds the
 * invitation gone (or this finds it used).
 */
async function pendingOwner(tx: Pick<Db, "select">, workspaceId: string, staffId: string) {
  if (!isUuid(workspaceId) || !isUuid(staffId)) throw new PlatformError("invitation-not-found");
  const [found] = await tx
    .select({ staff, workspace: workspaces })
    .from(staff)
    .innerJoin(workspaces, eq(staff.workspaceId, workspaces.id))
    .where(and(eq(staff.id, staffId), eq(staff.workspaceId, workspaceId), eq(staff.isOwner, true), isNotNull(staff.platformInvitedAt)))
    .for("update", { of: staff });
  if (!found) throw new PlatformError("invitation-not-found");
  const links = await tx.select({ usedAt: signInLinks.usedAt }).from(signInLinks).where(eq(signInLinks.staffId, staffId)).for("update");
  if (links.some((link) => link.usedAt !== null)) throw new PlatformError("invitation-not-found");
  return found;
}

/** A Platform owner invites an owner to an existing Workspace (one whose invitation was cancelled, say). Logged. */
export async function inviteWorkspaceOwner(db: Db, mailer: Mailer, actor: SignedInPlatformStaff, input: { workspaceId: string; ownerEmail: string; ownerName: string; adminOrigin: string; now?: Date }) {
  requirePlatformOwner(actor);
  const owner = checkedOwner(input);
  if (!isUuid(input.workspaceId)) throw new PlatformError("workspace-not-found");
  await db.transaction(async (tx) => {
    const [workspace] = await tx.select().from(workspaces).where(eq(workspaces.id, input.workspaceId));
    if (!workspace) throw new PlatformError("workspace-not-found");
    const [person] = await tx
      .insert(staff)
      .values({ workspaceId: workspace.id, email: owner.email, name: owner.name, isOwner: true, platformInvitedAt: input.now ?? new Date() })
      .onConflictDoNothing({ target: [staff.workspaceId, staff.email] })
      .returning({ id: staff.id });
    if (!person) throw new PlatformError("already-staff", "ownerEmail");
    await recordPlatformChange(tx, {
      actor: { id: actor.id, name: actor.name },
      kind: "workspace.owner_invited",
      summary: `Invited ${owner.email} as an owner`,
      workspace: { id: workspace.id, name: workspace.name, ownerSummary: `Band CMS invited ${owner.email} as an owner` },
      details: { staffId: person.id },
    });
    await sendInvitation(tx, mailer, { staffId: person.id, email: owner.email, workspace, adminOrigin: input.adminOrigin, now: input.now ?? new Date() });
  });
  log.info("platform.workspace.owner_invited", { workspaceId: input.workspaceId });
}

/** Send an unused owner invitation again, with a new 7-day link. Logged. */
export async function resendOwnerInvitation(db: Db, mailer: Mailer, actor: SignedInPlatformStaff, input: { workspaceId: string; staffId: string; adminOrigin: string; now?: Date }) {
  requirePlatformOwner(actor);
  await db.transaction(async (tx) => {
    const found = await pendingOwner(tx, input.workspaceId, input.staffId);
    await recordPlatformChange(tx, {
      actor: { id: actor.id, name: actor.name },
      kind: "workspace.invitation_resent",
      summary: `Sent ${found.staff.email}'s owner invitation again`,
      workspace: { id: found.workspace.id, name: found.workspace.name },
      details: { staffId: found.staff.id },
    });
    await sendInvitation(tx, mailer, { staffId: found.staff.id, email: found.staff.email, workspace: found.workspace, adminOrigin: input.adminOrigin, now: input.now ?? new Date() });
  });
  log.info("platform.workspace.invitation_resent", { workspaceId: input.workspaceId, staffId: input.staffId });
}

/** Cancel an unused owner invitation: the account it would have signed in to goes, and its links stop working. Logged. */
export async function cancelOwnerInvitation(db: Db, actor: SignedInPlatformStaff, input: { workspaceId: string; staffId: string }) {
  requirePlatformOwner(actor);
  await db.transaction(async (tx) => {
    const found = await pendingOwner(tx, input.workspaceId, input.staffId);
    await tx.delete(staff).where(eq(staff.id, found.staff.id));
    await recordPlatformChange(tx, {
      actor: { id: actor.id, name: actor.name },
      kind: "workspace.invitation_cancelled",
      summary: `Cancelled ${found.staff.email}'s owner invitation`,
      workspace: { id: found.workspace.id, name: found.workspace.name, ownerSummary: `Band CMS cancelled the invitation to ${found.staff.email}` },
      details: { staffId: found.staff.id },
    });
  });
  log.info("platform.workspace.invitation_cancelled", { workspaceId: input.workspaceId, staffId: input.staffId });
}
