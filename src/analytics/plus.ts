import type { Db } from "../db/client";

/** Whether the Site's visits are counted now: only while it has Plus. Past counts are kept either way. */
export async function countsVisits(_db: Pick<Db, "select">, _siteId: string, _now: Date) {
  // TODO(#175): siteHasPlus from src/billing/plan.ts.
  return true;
}
