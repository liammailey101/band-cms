import { isNull, lte, or } from "drizzle-orm";
import { sites } from "../db/schema";

/** Where a Site counts towards the bill at this time: not free, or its free period has ended. */
export const billedSite = (now: Date) => or(isNull(sites.freeUntil), lte(sites.freeUntil, now));
