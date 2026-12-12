"use client";

import { Button } from "../ui/button";
import { NeedsAttentionBadge } from "./needs-attention";
import { useReorderableRows } from "./use-reorderable-rows";

type Member = { id: string; name: string; role: string; current: boolean; href: string; needsAttention?: boolean };
type Row = Member & { key: number };

/**
 * The line-up in its order, posted as repeated `memberOrder` ids. Reordered
 * by dragging a member's handle or with Move up and Move down
 * (src/admin/components/use-reorderable-rows.ts); each name links to its edit screen.
 */
export function LineupOrderEditor({ members }: { members: Member[] }) {
  const { rows, announcement, listRef, moveButton, dragHandle, dropTarget } = useReorderableRows<Row>(
    () => members.map((member, i) => ({ ...member, key: i })),
    (row) => row.name,
  );
  return (
    <>
      <ol className="grid gap-2" ref={listRef}>
        {rows.map((row, index) => (
          <li key={row.key} className="flex flex-wrap items-center gap-3 rounded-md border p-3" {...dropTarget(index)}>
            <input type="hidden" name="memberOrder" value={row.id} />
            <span {...dragHandle(index)} className="cursor-grab select-none px-1 text-muted-foreground" title="Drag to reorder" aria-hidden="true">
              ⠿
            </span>
            <span className="min-w-48 flex-1">
              <a href={row.href} className="inline-block py-1 font-medium underline underline-offset-4">
                {row.name}
              </a>
              <span className="text-sm text-muted-foreground">
                {row.role ? ` · ${row.role}` : ""}
                {row.current ? "" : " · Former line-up"}
              </span>
              {row.needsAttention ? (
                <>
                  {" "}
                  <NeedsAttentionBadge />
                </>
              ) : null}
            </span>
            <Button variant="outline" size="sm" {...moveButton(index, "up")}>
              Move up
            </Button>
            <Button variant="outline" size="sm" {...moveButton(index, "down")}>
              Move down
            </Button>
          </li>
        ))}
      </ol>
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </>
  );
}
