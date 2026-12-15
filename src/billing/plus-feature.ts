import type { Db } from "../db/client";

/**
 * A Plus feature, for moving a Site back to Standard: `whatStops` says, in
 * words for the owner, what of it the Site uses that will stop (nothing when
 * it uses none), and `stop` does whatever must happen then, such as
 * cancelling something booked. Nothing is deleted (CONTEXT.md: Plan).
 */
export type PlusFeature = {
  name: string;
  whatStops(db: Db, siteId: string): Promise<string[]>;
  /** Run in the transaction that moves the Site to Standard. */
  stop?(tx: Tx, siteId: string): Promise<void>;
  /** Run in the transaction that puts the Site on Plus, such as giving it a Page the feature needs. */
  start?(tx: Tx, siteId: string): Promise<void>;
};

type Tx = Parameters<Parameters<Db["transaction"]>[0]>[0];
