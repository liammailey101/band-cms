import Link from "next/link";
import type { ReactNode } from "react";
import { CONTENT_BULK_ACTIONS } from "@/admin/bulk-actions";
import { readBulkConfirm, readBulkResult, type ShownBulkResult } from "@/admin/bulk-query";
import { Button } from "@/admin/ui/button";
import { isUuid } from "@/admin/uuid";
import { workspaceErrorMessage } from "@/admin/workspace-error";
import { BulkBar, FocusOnShow } from "./bulk-select";
import { FormError } from "./form-error";
import { Notice } from "./notice";

/** Each bulk action in words: the button, what was done, and what wasn't. */
export const BULK_WORDS: Record<string, { button: string; done: string; notDone: string; confirm?: string }> = {
  publish: { button: "Publish", done: "Published", notDone: "Not published" },
  unpublish: { button: "Unpublish", done: "Unpublished", notDone: "Not unpublished", confirm: "They come off every Site and stay as Drafts." },
  delete: { button: "Delete", done: "Deleted", notDone: "Not deleted", confirm: "This can't be undone." },
  "add-tags": { button: "Add tags", done: "Tagged", notDone: "Not tagged" },
  "remove-tags": { button: "Remove tags", done: "Changed the tags of", notDone: "Not changed" },
  "delete-unused": {
    button: "Delete",
    done: "Deleted",
    notDone: "Not deleted",
    confirm: "Only items that nothing uses, live or in a Draft, are deleted; any others are listed after. This can't be undone.",
  },
};

const countOf = (n: number, noun: readonly [string, string]) => `${n.toLocaleString("en-GB")} ${n === 1 ? noun[0] : noun[1]}`;

/** "Delete 3 Gigs?": the second step of an action that asks first. It takes focus as it appears. */
export function BulkConfirm({ action, ids, formAction, back, cancelHref, noun }: { action: string; ids: string[]; formAction: string; back: string; cancelHref: string; noun: readonly [string, string] }) {
  const words = BULK_WORDS[action];
  const what = countOf(ids.length, noun);
  return (
    <FocusOnShow labelledBy="bulk-confirm-title" className="mb-6 grid gap-3 rounded-lg border-2 border-destructive bg-card p-4 outline-none focus-visible:ring-[3px] focus-visible:ring-destructive/40">
      <h2 id="bulk-confirm-title" className="text-lg font-semibold">{`${words.button} ${what}?`}</h2>
      {words.confirm ? <p className="text-sm">{words.confirm}</p> : null}
      <form method="post" action={formAction} className="flex flex-wrap gap-3">
        <input type="hidden" name="action" value={action} />
        <input type="hidden" name="confirmed" value="yes" />
        <input type="hidden" name="back" value={back} />
        {ids.map((id) => (
          <input key={id} type="hidden" name="ids" value={id} />
        ))}
        <Button type="submit" variant="destructive">{`${words.button} ${what}`}</Button>
        <Button asChild variant="outline">
          <Link href={cancelHref}>Cancel</Link>
        </Button>
      </form>
    </FocusOnShow>
  );
}

/** What a bulk action did, and each item it refused with why. */
export function BulkResultNotice({ result, noun }: { result: ShownBulkResult | null; noun: readonly [string, string] }) {
  if (!result || !BULK_WORDS[result.action]) return null;
  const words = BULK_WORDS[result.action];
  const unlisted = result.refusedCount - result.refused.length;
  return (
    <Notice className="mb-6">
      <span className="grid gap-2">
        <span>{`${words.done} ${countOf(result.done, noun)}.`}</span>
        {result.refusedCount > 0 ? (
          <>
            <span>{`${words.notDone}: ${countOf(result.refusedCount, noun)}.`}</span>
            <ul className="list-disc pl-5">
              {result.refused.map((item, index) => (
                <li key={index}>{`${item.name}: ${item.message}`}</li>
              ))}
              {unlisted > 0 ? <li>{`And ${unlisted} more.`}</li> : null}
            </ul>
          </>
        ) : null}
      </span>
    </Notice>
  );
}

/** A row's tick box, named for the row so screen readers say which. */
export function RowTick({ formId, id, name }: { formId: string; id: string; name: string }) {
  return <input type="checkbox" name="ids" value={id} form={formId} aria-label={`Select ${name}`} className="size-4 accent-primary" />;
}

/** A list's own address settings (filters and page) for a bulk action to come back to. */
export function bulkBack(filter: Record<string, string>, page: string | undefined) {
  const query = new URLSearchParams(filter);
  if (page) query.set("page", page);
  return query.toString();
}

/**
 * Everything above a list for bulk actions: a refusal, the last action's result, "Delete 3 Gigs?"
 * when an action asks first, and, when there are rows, the bar with `children` as its buttons.
 */
export function BulkArea({ query, filter, base, formId, noun, total, actions, children }: { query: Record<string, string | undefined>; filter: Record<string, string>; base: string; formId: string; noun: readonly [string, string]; total: number; actions: readonly string[]; children: ReactNode }) {
  const back = bulkBack(filter, query.page);
  const confirm = readBulkConfirm(query, actions);
  // The rows to keep ticked: those being confirmed, or those of a confirm just cancelled.
  const ticked = confirm?.ids ?? (query.ticked ?? "").split(",").filter(isUuid);
  return (
    <>
      <FormError message={workspaceErrorMessage(query.bulkError)} className="mb-6" />
      <BulkResultNotice result={readBulkResult(query)} noun={noun} />
      {confirm ? <BulkConfirm action={confirm.action} ids={confirm.ids} formAction={`${base}/bulk`} back={back} cancelHref={`${base}?${new URLSearchParams([...new URLSearchParams(back), ["ticked", confirm.ids.join(",")]])}`} noun={noun} /> : null}
      {total > 0 ? (
        <BulkBar formId={formId} action={`${base}/bulk`} back={back} ticked={ticked}>
          {children}
        </BulkBar>
      ) : null}
    </>
  );
}

/** A Content list's bulk actions: Publish and Unpublish for those who may publish, and Delete. */
export function ContentBulk({ canPublish, ...area }: Omit<Parameters<typeof BulkArea>[0], "actions" | "children"> & { canPublish: boolean }) {
  return (
    <BulkArea {...area} actions={CONTENT_BULK_ACTIONS}>
      {canPublish ? (
        <>
          <Button type="submit" name="action" value="publish" variant="secondary" size="sm">
            Publish
          </Button>
          <Button type="submit" name="action" value="unpublish" variant="secondary" size="sm">
            Unpublish
          </Button>
        </>
      ) : null}
      <Button type="submit" name="action" value="delete" variant="destructive-outline" size="sm">
        Delete
      </Button>
    </BulkArea>
  );
}
