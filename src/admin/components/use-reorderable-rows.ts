"use client";

import { useEffect, useRef, useState, type DragEvent } from "react";

type Keyed = { key: number };
type FocusTarget = { key: number; control: string } | { key: null } | null;

/**
 * Rows an Editor puts in order (a tracklist, a gallery's photos): by dragging
 * a row's handle, or (WCAG 2.5.7, and for keyboard users) with its Move up and
 * Move down buttons. Each move is read out through `announcement`, and focus
 * stays on the moved row (WCAG 2.4.3): when it reaches the top or bottom, its
 * other move button takes focus.
 *
 * Rows mark themselves with `data-row={key}` and their controls with
 * `data-control="up" | "down" | ...`, so focus can find them after React
 * re-renders the list.
 */
export function useReorderableRows<Row extends Keyed>(initial: () => Row[], nameOf: (row: Row) => string) {
  const [rows, setRows] = useState<Row[]>(initial);
  const [announcement, setAnnouncement] = useState("");
  const [focusAfter, setFocusAfter] = useState<FocusTarget>(null);
  const dragged = useRef<number | null>(null);
  const listRef = useRef<HTMLOListElement>(null);
  /** Where focus goes when the last row is removed. */
  const fallbackRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!focusAfter) return;
    if (focusAfter.key === null) {
      fallbackRef.current?.focus();
    } else {
      const row = listRef.current?.querySelector(`[data-row="${focusAfter.key}"]`);
      const find = (control: string) => row?.querySelector<HTMLElement>(`[data-control="${control}"]:not(:disabled)`);
      const other = focusAfter.control === "up" ? "down" : focusAfter.control === "down" ? "up" : focusAfter.control;
      (find(focusAfter.control) ?? find(other))?.focus();
    }
    setFocusAfter(null);
  }, [focusAfter]);

  function move(from: number, to: number, control?: "up" | "down") {
    if (to < 0 || to >= rows.length || from === to) return;
    const next = [...rows];
    const [row] = next.splice(from, 1);
    next.splice(to, 0, row);
    setRows(next);
    setAnnouncement(`${nameOf(row)} moved to position ${to + 1} of ${next.length}.`);
    if (control) setFocusAfter({ key: row.key, control });
  }

  /** Drop a row, moving focus to its neighbour's `control` (or the fallback when none is left). */
  function remove(index: number, control: string) {
    const removed = rows[index];
    const neighbour = rows[index + 1] ?? rows[index - 1];
    setRows(rows.filter((_, i) => i !== index));
    setFocusAfter(neighbour ? { key: neighbour.key, control } : { key: null });
    setAnnouncement(`${nameOf(removed)} removed.`);
  }

  return {
    rows,
    setRows,
    announcement,
    setAnnouncement,
    remove,
    listRef,
    fallbackRef,
    /** Props for a row's Move up or Move down button. */
    moveButton(index: number, direction: "up" | "down") {
      const to = direction === "up" ? index - 1 : index + 1;
      return {
        type: "button" as const,
        "data-control": direction,
        disabled: to < 0 || to >= rows.length,
        "aria-label": `Move ${direction}: ${nameOf(rows[index])}`,
        onClick: () => move(index, to, direction),
      };
    },
    /** Props for a row's drag handle. */
    dragHandle(index: number) {
      return {
        draggable: true,
        onDragStart: (event: DragEvent) => {
          dragged.current = index;
          event.dataTransfer.effectAllowed = "move";
          // Firefox starts a drag only when it carries data.
          event.dataTransfer.setData("text/plain", nameOf(rows[index]));
        },
      };
    },
    /** Props for a row, as a place to drop. */
    dropTarget(index: number) {
      return {
        "data-row": rows[index].key,
        onDragOver: (event: DragEvent) => event.preventDefault(),
        onDrop: (event: DragEvent) => {
          event.preventDefault();
          if (dragged.current !== null) move(dragged.current, index);
          dragged.current = null;
        },
      };
    },
  };
}
