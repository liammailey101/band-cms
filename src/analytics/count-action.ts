import type { Db } from "../db/client";
import { siteHasPlus } from "../billing/plus-check";
import { log } from "../observability/log";
import type { AnalyticsAction, ClickAction } from "./actions";
import { recordAction, recordClick, type Click } from "./counting";

/**
 * Count an action a visitor did on a Site (#190), if the Site has Plus. Never throws: an action is
 * never refused or undone because counting it failed.
 */
export async function countAction(db: Db, siteId: string, action: AnalyticsAction, now = new Date()) {
  try {
    if (await siteHasPlus(db, siteId)) await recordAction(db, siteId, action, now);
  } catch (error) {
    log.error("analytics.count_failed", error, { siteId, action });
  }
}

/** Count a ticket or Listen click a browser reported (#190), if the Site has Plus: once a day per visitor and link. Never throws. */
export async function countClick(db: Db, click: Click, action: ClickAction, now = new Date()) {
  try {
    if (await siteHasPlus(db, click.siteId)) await recordClick(db, click, action, now);
  } catch (error) {
    log.error("analytics.count_failed", error, { siteId: click.siteId, action });
  }
}
