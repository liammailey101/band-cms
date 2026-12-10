import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { approvals, type ContentType } from "../db/schema";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** An item went live or was deleted: any Approval waiting for it, or sent back, is over. */
export async function clearApproval(tx: Db | Tx, contentType: ContentType, itemId: string) {
  await tx.delete(approvals).where(and(eq(approvals.contentType, contentType), eq(approvals.itemId, itemId)));
}

/**
 * The Draft changed: a waiting Approval no longer matches what Staff would see,
 * so it is withdrawn until the Draft is submitted again. A sent-back one keeps
 * its note for the contributor to work from.
 */
export async function withdrawPendingApproval(tx: Db | Tx, contentType: ContentType, itemId: string) {
  await tx
    .delete(approvals)
    .where(and(eq(approvals.contentType, contentType), eq(approvals.itemId, itemId), eq(approvals.status, "pending")));
}
