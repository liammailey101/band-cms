import { and, eq } from "drizzle-orm";
import type { Db } from "../db/client";
import { approvals, type ContentType } from "../db/schema";

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];

/** An item went live or was deleted: any Approval waiting for it, or sent back, is over. */
export async function clearApproval(tx: Db | Tx, contentType: ContentType, itemId: string) {
  await tx.delete(approvals).where(and(eq(approvals.contentType, contentType), eq(approvals.itemId, itemId)));
}
