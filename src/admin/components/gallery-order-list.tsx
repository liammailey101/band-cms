"use client";

import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { useReorderableRows } from "./use-reorderable-rows";

export type OrderedGallery = { id: string; title: string; dateLabel: string; published: boolean };

type Row = OrderedGallery & { key: number };

/**
 * An Artist's galleries in their hand-set order, posted in order as repeated
 * `gallery` fields. Reordered by dragging a gallery's handle or with Move up
 * and Move down (src/admin/components/use-reorderable-rows.ts).
 */
export function GalleryOrderList({ galleries }: { galleries: OrderedGallery[] }) {
  const { rows, announcement, listRef, moveButton, dragHandle, dropTarget } = useReorderableRows<Row>(
    () => galleries.map((gallery, i) => ({ ...gallery, key: i })),
    (row) => row.title,
  );
  return (
    <>
      <ol className="grid gap-2" ref={listRef}>
        {rows.map((row, index) => (
          <li key={row.key} className="flex flex-wrap items-center gap-3 rounded-md border p-3" {...dropTarget(index)}>
            <input type="hidden" name="gallery" value={row.id} />
            <span {...dragHandle(index)} className="cursor-grab select-none px-1 text-muted-foreground" title="Drag to reorder" aria-hidden="true">
              ⠿
            </span>
            <span className="min-w-48 flex-1">
              <span className="font-medium">
                {/* The list's own numbering is read out; this one is for the eye. */}
                <span aria-hidden="true">{`${index + 1}. `}</span>
                {row.title}
              </span>
              <span className="block text-sm text-muted-foreground">{row.dateLabel}</span>
            </span>
            {row.published ? null : <Badge variant="muted">Not published</Badge>}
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
