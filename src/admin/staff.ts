import { and, asc, eq, inArray, desc, sql } from "drizzle-orm";
import { searchWhere } from "../db/like";
import type { ListFilter } from "./lists/list-filter";
import { countRows, fetchPage, limited, type PageRequest, type Paged } from "@/db/paging";
import type { Db } from "../db/client";
import { artistRole, artistRoles, artists, staff, type ArtistRole } from "../db/schema";
import type { Mailer } from "../email/mailer";
import { createSignInLink, normaliseEmail, signInLinkUrl } from "./sign-in";
import { log } from "../observability/log";
import { checkFields, need } from "./forms/problems";
import { CHECKS } from "./forms/rules";
import { isUuid } from "./uuid";
import { WorkspaceError } from "./workspace-error";

/** How long the sign-in link in an invitation works for. */
export const INVITATION_LINK_LIFETIME_MS = 7 * 24 * 60 * 60 * 1000;

/**
 * Roles to set, by Artist id: a role gives or changes it, null takes it away.
 * Values may come straight from a form; they are checked when applied.
 */
export type RoleChanges = Record<string, ArtistRole | null>;

export type StaffMember = {
  id: string;
  email: string;
  name: string;
  isOwner: boolean;
  roles: { artistId: string; artistName: string; role: ArtistRole }[];
};

/** Everyone in the Workspace, owners first then by email, each with their roles by Artist name. */
export async function listStaff(db: Db, workspaceId: string, options: { filter?: ListFilter; page?: PageRequest } = {}): Promise<Paged<StaffMember>> {
  const { filter = {}, page } = options;
  const where = and(
    eq(staff.workspaceId, workspaceId),
    searchWhere(filter.q, staff.name, staff.email),
    filter.kind === "owners" ? eq(staff.isOwner, true) : filter.kind === "staff" ? eq(staff.isOwner, false) : undefined,
  );
  const order =
    filter.sort === "name" ? [asc(sql`lower(${staff.name})`), asc(staff.email)] : filter.sort === "newest" ? [desc(staff.createdAt), asc(staff.email)] : [desc(staff.isOwner), asc(staff.email)];
  return fetchPage(page, () => countRows(db, staff, where), async (limit, offset) => {
    // Owners first, then everyone by email.
    const people = await limited(
      db.select({ id: staff.id, email: staff.email, name: staff.name, isOwner: staff.isOwner }).from(staff).where(where).orderBy(...order).$dynamic(),
      limit,
      offset,
    );
    return withRoles(db, people);
  });
}

/** Each person with the Artists they hold a role on, by Artist name. */
async function withRoles(db: Db, people: Omit<StaffMember, "roles">[]): Promise<StaffMember[]> {
  if (people.length === 0) return [];

  const roles = await db
    .select({
      staffId: artistRoles.staffId,
      artistId: artistRoles.artistId,
      artistName: artists.name,
      role: artistRoles.role,
    })
    .from(artistRoles)
    .innerJoin(artists, eq(artistRoles.artistId, artists.id))
    .where(inArray(artistRoles.staffId, people.map((p) => p.id)))
    .orderBy(asc(artists.name));

  return people.map((person) => ({
    ...person,
    roles: roles
      .filter((r) => r.staffId === person.id)
      .map(({ artistId, artistName, role }) => ({ artistId, artistName, role })),
  }));
}

/** One Staff member of the Workspace with their roles, or null. */
export async function findStaffMember(db: Db, workspaceId: string, staffId: string): Promise<StaffMember | null> {
  if (!isUuid(staffId)) return null;
  const [person] = await db
    .select({ id: staff.id, email: staff.email, name: staff.name, isOwner: staff.isOwner })
    .from(staff)
    .where(and(eq(staff.id, staffId), eq(staff.workspaceId, workspaceId)));
  if (!person) return null;
  const roles = await db
    .select({ artistId: artistRoles.artistId, artistName: artists.name, role: artistRoles.role })
    .from(artistRoles)
    .innerJoin(artists, eq(artistRoles.artistId, artists.id))
    .where(eq(artistRoles.staffId, person.id))
    .orderBy(asc(artists.name));
  return { ...person, roles };
}

/**
 * Invite a person into this Workspace: create their Staff account with its
 * roles, and email them a link that signs them in (ADR 0004: the account is
 * in this Workspace only, whatever accounts the same email has elsewhere).
 */
export async function inviteStaff(
  db: Db,
  mailer: Mailer,
  input: {
    workspace: { id: string; slug: string; name: string };
    invitedBy: { name: string };
    email: string;
    name: string;
    roles: RoleChanges;
    adminOrigin: string;
    now?: Date;
  },
) {
  const now = input.now ?? new Date();
  const { email, name } = checkFields({
    email: () => need(CHECKS.email(normaliseEmail(input.email)), "email"),
    name: () => need(CHECKS.optionalName(input.name), "name"),
  });

  // Send inside the transaction: if the email cannot be sent, no account is left behind.
  const staffId = await db.transaction(async (tx) => {
    const [person] = await tx
      .insert(staff)
      .values({ workspaceId: input.workspace.id, email, name: name || email })
      .onConflictDoNothing({ target: [staff.workspaceId, staff.email] })
      .returning({ id: staff.id });
    if (!person) throw new WorkspaceError("already-staff");
    await applyRoles(tx, input.workspace.id, person.id, input.roles);
    const token = await createSignInLink(tx, person.id, INVITATION_LINK_LIFETIME_MS, now);
    await mailer.send({
      kind: "invitation",
      to: email,
      workspaceName: input.workspace.name,
      invitedByName: input.invitedBy.name,
      link: signInLinkUrl(input.adminOrigin, input.workspace.slug, token),
    });
    return person.id;
  });
  log.info("staff.invited", { workspaceId: input.workspace.id, staffId, roles: input.roles });
}

/** Give, change or take away a Staff member's roles on the Artists named. */
export async function setStaffRoles(db: Db, workspaceId: string, staffId: string, roles: RoleChanges) {
  await db.transaction(async (tx) => {
    const person = await staffInWorkspace(tx, workspaceId, staffId);
    if (person.isOwner) throw new WorkspaceError("owner-needs-no-roles");
    await applyRoles(tx, workspaceId, staffId, roles);
  });
  log.info("staff.roles_changed", { workspaceId, staffId, roles });
}

/** Remove a Staff account from the Workspace; its sessions end with it. Owners stay. */
export async function removeStaff(db: Db, workspaceId: string, staffId: string) {
  await db.transaction(async (tx) => {
    const person = await staffInWorkspace(tx, workspaceId, staffId);
    if (person.isOwner) throw new WorkspaceError("owner-cannot-be-removed");
    await tx.delete(staff).where(eq(staff.id, staffId));
  });
  log.info("staff.removed", { workspaceId, staffId });
}

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

async function staffInWorkspace(tx: Tx, workspaceId: string, staffId: string) {
  if (!isUuid(staffId)) throw new WorkspaceError("staff-not-found");
  const [person] = await tx
    .select({ isOwner: staff.isOwner })
    .from(staff)
    .where(and(eq(staff.id, staffId), eq(staff.workspaceId, workspaceId)));
  if (!person) throw new WorkspaceError("staff-not-found");
  return person;
}

async function applyRoles(tx: Tx, workspaceId: string, staffId: string, roles: RoleChanges) {
  const artistIds = Object.keys(roles);
  if (artistIds.length === 0) return;
  for (const role of Object.values(roles)) {
    if (role !== null && !artistRole.enumValues.includes(role)) throw new WorkspaceError("role-invalid");
  }
  if (!artistIds.every(isUuid)) throw new WorkspaceError("artist-not-found");
  const owned = await tx
    .select({ id: artists.id, contributorsEnabled: artists.contributorsEnabled })
    .from(artists)
    .where(and(inArray(artists.id, artistIds), eq(artists.workspaceId, workspaceId)));
  if (owned.length !== artistIds.length) throw new WorkspaceError("artist-not-found");
  // An Artist contributor role can be given only where the owner has turned contributors on; one already held may be kept.
  const closed = new Set(owned.filter((artist) => !artist.contributorsEnabled).map((artist) => artist.id));
  const asked = Object.entries(roles).filter(([artistId, role]) => role === "contributor" && closed.has(artistId));
  if (asked.length > 0) {
    const held = await tx
      .select({ artistId: artistRoles.artistId })
      .from(artistRoles)
      .where(and(eq(artistRoles.staffId, staffId), eq(artistRoles.role, "contributor"), inArray(artistRoles.artistId, asked.map(([artistId]) => artistId))));
    if (held.length !== asked.length) throw new WorkspaceError("contributors-off");
  }

  for (const [artistId, role] of Object.entries(roles)) {
    if (role === null) {
      await tx
        .delete(artistRoles)
        .where(and(eq(artistRoles.staffId, staffId), eq(artistRoles.artistId, artistId)));
    } else {
      await tx
        .insert(artistRoles)
        .values({ staffId, artistId, role })
        .onConflictDoUpdate({ target: [artistRoles.staffId, artistRoles.artistId], set: { role } });
    }
  }
}

/** The prefix of a role choice's field name in admin forms: `role:<artistId>`. */
export const ROLE_FIELD_PREFIX = "role:";

/**
 * Role choices from a posted form, one `role:<artistId>` field per Artist; an
 * empty choice takes the role away. Values are checked when applied.
 */
export function roleChangesFromForm(form: FormData): RoleChanges {
  const changes: RoleChanges = Object.create(null);
  for (const [key, value] of form.entries()) {
    if (!key.startsWith(ROLE_FIELD_PREFIX) || typeof value !== "string") continue;
    changes[key.slice(ROLE_FIELD_PREFIX.length)] = value === "" ? null : (value as ArtistRole);
  }
  return changes;
}
