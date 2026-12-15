import { eq, sql } from "drizzle-orm";
import type { Db } from "../db/client";
import { artists, billingAccounts, sites, workspaces } from "../db/schema";
import { billedSite } from "./billed-site";
import { PAYMENT_SET_UP } from "./standing";

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * For a Workspace we invited (#270): how many days are left to add payment
 * details, while it has billed Sites and none are added yet. Null when there
 * is nothing to pay, payment is set up, or it was never invited.
 */
export async function paymentDue(db: Db, workspaceId: string, now = new Date()) {
  const [row] = await db
    .select({
      dueBy: workspaces.paymentDueBy,
      status: billingAccounts.status,
      billedSites: sql<number>`(select count(*)::int from ${sites} inner join ${artists} on ${sites.artistId} = ${artists.id} where ${artists.workspaceId} = ${workspaces.id} and ${billedSite(now)})`,
    })
    .from(workspaces)
    .leftJoin(billingAccounts, eq(billingAccounts.workspaceId, workspaces.id))
    .where(eq(workspaces.id, workspaceId));
  if (!row?.dueBy || (row.status !== null && PAYMENT_SET_UP.includes(row.status)) || row.billedSites === 0) return null;
  return { dueBy: row.dueBy, daysLeft: Math.max(0, Math.ceil((row.dueBy.getTime() - now.getTime()) / DAY_MS)) };
}
