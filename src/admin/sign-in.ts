import { createHash, randomBytes } from "node:crypto";
import { and, eq, gt, isNull } from "drizzle-orm";
import type { Db } from "../db/client";
import { signInLinks, staff, staffSessions, workspaces } from "../db/schema";
import type { Mailer } from "../email/mailer";
import { log } from "../observability/log";
import { adminPath } from "./paths";

/** How long an emailed sign-in link works for. */
export const SIGN_IN_LINK_LIFETIME_MS = 15 * 60 * 1000;
/** How long Staff stay signed in after using a link. */
export const SESSION_LIFETIME_MS = 30 * 24 * 60 * 60 * 1000;

export async function findWorkspaceBySlug(db: Db, slug: string) {
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.slug, slug));
  return workspace ?? null;
}

/**
 * Email a single-use sign-in link to the Staff account with this address in
 * this Workspace. Sends nothing, and says nothing different, when there is no
 * such account, so the sign-in form never reveals who has one.
 */
export async function requestSignInLink(
  db: Db,
  mailer: Mailer,
  input: { workspaceSlug: string; email: string; adminOrigin: string; now?: Date },
) {
  const now = input.now ?? new Date();
  const [found] = await db
    .select({ staffId: staff.id, email: staff.email, workspaceName: workspaces.name })
    .from(staff)
    .innerJoin(workspaces, eq(staff.workspaceId, workspaces.id))
    .where(
      and(eq(workspaces.slug, input.workspaceSlug), eq(staff.email, normaliseEmail(input.email))),
    );
  log.info("auth.sign_in_link.requested", { workspaceSlug: input.workspaceSlug, matched: Boolean(found) });
  if (!found) return;

  const token = await createSignInLink(db, found.staffId, SIGN_IN_LINK_LIFETIME_MS, now);
  await mailer.send({
    kind: "sign-in",
    to: found.email,
    workspaceName: found.workspaceName,
    link: signInLinkUrl(input.adminOrigin, input.workspaceSlug, token),
  });
}

/** Store a new single-use sign-in link for a Staff account and return its token. */
export async function createSignInLink(
  db: Pick<Db, "insert">,
  staffId: string,
  lifetimeMs: number,
  now: Date,
) {
  const token = newToken();
  await db.insert(signInLinks).values({
    staffId,
    tokenHash: hashToken(token),
    expiresAt: new Date(now.getTime() + lifetimeMs),
  });
  return token;
}

/** Where a sign-in link token is used: the Workspace's own verify page. */
export function signInLinkUrl(adminOrigin: string, workspaceSlug: string, token: string) {
  return `${adminOrigin}${adminPath(workspaceSlug, "/sign-in/verify")}?token=${token}`;
}

/**
 * Use a sign-in link at a Workspace's sign-in address. Returns a new session,
 * or null when the link is unknown, expired, already used or belongs to
 * another Workspace.
 */
export async function redeemSignInLink(
  db: Db,
  input: { workspaceSlug: string; token: string; now?: Date },
) {
  const now = input.now ?? new Date();
  if (!input.token) return null;

  const session = await db.transaction(async (tx) => {
    const [link] = await tx
      .select({ id: signInLinks.id, staffId: signInLinks.staffId })
      .from(signInLinks)
      .innerJoin(staff, eq(signInLinks.staffId, staff.id))
      .innerJoin(workspaces, eq(staff.workspaceId, workspaces.id))
      .where(
        and(
          eq(signInLinks.tokenHash, hashToken(input.token)),
          eq(workspaces.slug, input.workspaceSlug),
        ),
      );
    if (!link) {
      log.info("auth.sign_in.failed", { workspaceSlug: input.workspaceSlug, reason: "unknown-link" });
      return null;
    }

    // Claim the link in one statement so two simultaneous uses cannot both win.
    const claimed = await tx
      .update(signInLinks)
      .set({ usedAt: now })
      .where(
        and(
          eq(signInLinks.id, link.id),
          isNull(signInLinks.usedAt),
          gt(signInLinks.expiresAt, now),
        ),
      )
      .returning({ id: signInLinks.id });
    if (claimed.length === 0) {
      log.info("auth.sign_in.failed", { workspaceSlug: input.workspaceSlug, reason: "link-used-or-expired" });
      return null;
    }

    const sessionToken = newToken();
    const expiresAt = new Date(now.getTime() + SESSION_LIFETIME_MS);
    await tx
      .insert(staffSessions)
      .values({ staffId: link.staffId, tokenHash: hashToken(sessionToken), expiresAt });
    return { sessionToken, expiresAt, staffId: link.staffId };
  });
  if (!session) return null;
  log.info("auth.signed_in", { workspaceSlug: input.workspaceSlug, staffId: session.staffId });
  return { sessionToken: session.sessionToken, expiresAt: session.expiresAt };
}

/**
 * The Staff member a session token signs in, provided the session is live and
 * belongs to this Workspace. Null otherwise.
 */
export async function findSignedInStaff(
  db: Db,
  input: { workspaceSlug: string; sessionToken: string; now?: Date },
) {
  const now = input.now ?? new Date();
  if (!input.sessionToken) return null;
  const [found] = await db
    .select({ staff, workspace: workspaces })
    .from(staffSessions)
    .innerJoin(staff, eq(staffSessions.staffId, staff.id))
    .innerJoin(workspaces, eq(staff.workspaceId, workspaces.id))
    .where(
      and(
        eq(staffSessions.tokenHash, hashToken(input.sessionToken)),
        eq(workspaces.slug, input.workspaceSlug),
        gt(staffSessions.expiresAt, now),
      ),
    );
  return found ?? null;
}

/** Sign out: the session token stops working. */
export async function endSession(db: Db, sessionToken: string) {
  if (!sessionToken) return;
  const ended = await db
    .delete(staffSessions)
    .where(eq(staffSessions.tokenHash, hashToken(sessionToken)))
    .returning({ staffId: staffSessions.staffId });
  if (ended[0]) log.info("auth.signed_out", { staffId: ended[0].staffId });
}


export function normaliseEmail(email: string) {
  return email.trim().toLowerCase();
}

function newToken() {
  return randomBytes(32).toString("base64url");
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
