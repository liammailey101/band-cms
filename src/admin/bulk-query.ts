import type { BulkResult } from "./bulk-actions";
import { isUuid } from "./uuid";
import { WORKSPACE_ERROR_MESSAGES } from "./workspace-error";

/**
 * A bulk action's confirmation and result travel in the list's address, after its own settings
 * (filters, page), so the list comes back as it was. Only ids and error codes are trusted from it:
 * the result's names are shown as text.
 */

/** Refused items listed by name after a bulk action; any more are counted. */
const MAX_LISTED = 10;

const BULK_SETTINGS = ["confirm", "ids", "ticked", "bulk", "done", "refused", "refusedCount", "bulkError"];

/** A list's own address settings sent with a bulk action, without any earlier bulk action's. */
export function cleanBack(back: string) {
  const query = new URLSearchParams(back.replace(/^\?/, ""));
  for (const name of BULK_SETTINGS) query.delete(name);
  return query.toString();
}

/** The list's address settings asking to confirm `action` on `ids`. */
export function bulkConfirmQuery(action: string, ids: readonly string[], back: string) {
  const query = new URLSearchParams(back);
  query.set("confirm", action);
  query.set("ids", ids.join(","));
  return query.toString();
}

/** The confirmation asked for, if any: a known action and the real item ids. */
export function readBulkConfirm<A extends string>(query: { confirm?: string; ids?: string }, actions: readonly A[]): { action: A; ids: string[] } | null {
  const action = actions.find((known) => known === query.confirm);
  const ids = (query.ids ?? "").split(",").filter(isUuid);
  return action && ids.length > 0 ? { action, ids } : null;
}

/** The list's address settings with a bulk action's result. */
export function bulkResultQuery(action: string, result: BulkResult, back: string) {
  const query = new URLSearchParams(back);
  query.delete("confirm");
  query.delete("ids");
  query.set("bulk", action);
  query.set("done", String(result.done));
  if (result.refused.length > 0) {
    query.set("refusedCount", String(result.refused.length));
    query.set("refused", JSON.stringify(result.refused.slice(0, MAX_LISTED).map(({ name, code }) => [name.slice(0, 120), code])));
  }
  return query.toString();
}

export type ShownBulkResult = { action: string; done: number; refused: { name: string; message: string }[]; refusedCount: number };

/** A bulk action's result from the address, with each refusal's message; null when there is none to show. */
export function readBulkResult(query: { bulk?: string; done?: string; refused?: string; refusedCount?: string }): ShownBulkResult | null {
  if (!query.bulk || !/^\d+$/.test(query.done ?? "")) return null;
  let listed: unknown = [];
  try {
    listed = JSON.parse(query.refused ?? "[]");
  } catch {
    listed = [];
  }
  const refused = (Array.isArray(listed) ? listed : []).flatMap((entry) =>
    Array.isArray(entry) && typeof entry[0] === "string" && typeof entry[1] === "string" && Object.hasOwn(WORKSPACE_ERROR_MESSAGES, entry[1])
      ? [{ name: entry[0], message: WORKSPACE_ERROR_MESSAGES[entry[1] as keyof typeof WORKSPACE_ERROR_MESSAGES] }]
      : [],
  );
  return { action: query.bulk, done: Number(query.done), refused: refused.slice(0, MAX_LISTED), refusedCount: Math.max(refused.length, Number(query.refusedCount) || 0) };
}
