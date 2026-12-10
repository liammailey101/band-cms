"use client";

import { Button } from "../ui/button";
import { Input } from "../ui/input";
import { Label } from "../ui/label";
import { useReorderableRows } from "./use-reorderable-rows";

export type EditorPhoto = {
  media: string;
  caption: string;
  credit: string;
  title: string;
  /** A small copy to show beside it, or null when the media is gone. */
  thumbnail: string | null;
  /** Where its alt text is edited. */
  href: string;
  needsAltText: boolean;
};

type Row = EditorPhoto & { key: number };

type Props = {
  idPrefix: string;
  photos: EditorPhoto[];
  /** The message to read out when the photos were refused; the first caption gets focus. */
  error?: string;
};

/**
 * The photos of the Photo gallery form, posted in order as repeated
 * `photoMedia`, `photoCaption` and `photoCredit` fields; a ticked
 * `photoRemove` takes a photo out on save. Reordered by dragging a photo's
 * handle or with Move up and Move down (src/admin/components/use-reorderable-rows.ts).
 */
export function PhotoListEditor({ idPrefix, photos, error }: Props) {
  const { rows, setRows, announcement, listRef, moveButton, dragHandle, dropTarget } = useReorderableRows<Row>(
    () => photos.map((photo, i) => ({ ...photo, key: i })),
    (row) => row.title,
  );
  const errorId = `${idPrefix}-photos-error`;
  const hintId = `${idPrefix}-photos-hint`;

  function update(index: number, change: Partial<Row>) {
    setRows(rows.map((row, i) => (i === index ? { ...row, ...change } : row)));
  }

  return (
    <fieldset className="grid gap-3" aria-describedby={error ? `${hintId} ${errorId}` : hintId}>
      <legend className="mb-1 text-base font-semibold">{`Photos (${rows.length})`}</legend>
      <p id={hintId} className="text-sm text-muted-foreground">
        In the order shown. Drag a photo by its handle, or use Move up and Move down. Tick Remove to take a photo out when you save; it stays in the media library.
      </p>
      {error ? (
        <p id={errorId} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      {rows.length === 0 ? <p className="text-sm">No photos yet. Add some from the media library below.</p> : null}
      <ol className="grid gap-3" ref={listRef}>
        {rows.map((row, index) => {
          const id = `${idPrefix}-photo-${row.key}`;
          return (
            <li key={row.key} className="flex flex-wrap items-start gap-3 rounded-md border p-3" {...dropTarget(index)}>
              <input type="hidden" name="photoMedia" value={row.media} />
              <span {...dragHandle(index)} className="cursor-grab select-none self-center px-1 text-muted-foreground" title="Drag to reorder" aria-hidden="true">
                ⠿
              </span>
              {row.thumbnail ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={row.thumbnail} alt="" className="size-20 rounded-md border object-cover" loading="lazy" />
              ) : null}
              <div className="grid min-w-56 flex-1 gap-2">
                <p className="text-sm font-medium">
                  {`${index + 1}. ${row.title}`}
                  {row.needsAltText ? (
                    <>
                      {" "}
                      <a href={row.href} className="text-destructive underline underline-offset-4">
                        Needs alt text<span className="sr-only">{`: ${row.title}`}</span>
                      </a>
                    </>
                  ) : null}
                </p>
                <div className="grid gap-1">
                  <Label htmlFor={`${id}-caption`}>
                    Caption<span className="sr-only">{` of photo ${index + 1}`}</span>
                  </Label>
                  <Input
                    id={`${id}-caption`}
                    name="photoCaption"
                    data-control="caption"
                    value={row.caption}
                    maxLength={300}
                    onChange={(event) => update(index, { caption: event.target.value })}
                    aria-invalid={error && index === 0 ? true : undefined}
                    aria-describedby={error && index === 0 ? errorId : undefined}
                    autoFocus={!!error && index === 0}
                  />
                </div>
                <div className="grid gap-1">
                  <Label htmlFor={`${id}-credit`}>
                    Photo by<span className="sr-only">{` (photo ${index + 1})`}</span>
                  </Label>
                  <Input id={`${id}-credit`} name="photoCredit" value={row.credit} maxLength={200} onChange={(event) => update(index, { credit: event.target.value })} />
                </div>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <Button variant="outline" size="sm" {...moveButton(index, "up")}>
                  Move up
                </Button>
                <Button variant="outline" size="sm" {...moveButton(index, "down")}>
                  Move down
                </Button>
                <span className="flex items-center gap-2">
                  <input type="checkbox" id={`${id}-remove`} name="photoRemove" value={row.media} className="size-4 accent-primary" />
                  <Label htmlFor={`${id}-remove`}>
                    Remove<span className="sr-only">{`: ${row.title}`}</span>
                  </Label>
                </span>
              </div>
            </li>
          );
        })}
      </ol>
      <p className="sr-only" role="status" aria-live="polite">
        {announcement}
      </p>
    </fieldset>
  );
}
