"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";

/** The ticked rows of the list whose bulk form is `formId`. */
function rowBoxes(formId: string) {
  return [...document.querySelectorAll<HTMLInputElement>(`input[type=checkbox][name=ids][form="${CSS.escape(formId)}"]`)];
}

/** How many rows of `formId` are ticked, kept up to date as boxes change. Null until the browser has counted. */
function useTicked(formId: string) {
  const [ticked, setTicked] = useState<{ count: number; of: number } | null>(null);
  useEffect(() => {
    const count = () => {
      const boxes = rowBoxes(formId);
      setTicked({ count: boxes.filter((box) => box.checked).length, of: boxes.length });
    };
    count();
    document.addEventListener("change", count);
    return () => document.removeEventListener("change", count);
  }, [formId]);
  return ticked;
}

/** "Select all on this page": ticks or clears every row, and shows part-ticked when only some are. */
export function SelectAllRows({ formId }: { formId: string }) {
  const box = useRef<HTMLInputElement>(null);
  const ticked = useTicked(formId);
  useEffect(() => {
    if (!box.current || !ticked) return;
    box.current.checked = ticked.of > 0 && ticked.count === ticked.of;
    box.current.indeterminate = ticked.count > 0 && ticked.count < ticked.of;
  }, [ticked]);
  return (
    <input
      ref={box}
      type="checkbox"
      aria-label="Select all on this page"
      className="size-4 accent-primary"
      onChange={(event) => {
        const on = event.currentTarget.checked;
        for (const row of rowBoxes(formId)) row.checked = on;
        document.dispatchEvent(new Event("change"));
      }}
    />
  );
}

/**
 * The bar of actions for the ticked rows: "3 selected", read out politely as it changes, and a button
 * for each action. Without JavaScript the count isn't shown, and sending with nothing ticked is refused.
 */
export function BulkBar({ formId, action, back, children }: { formId: string; action: string; back: string; children: ReactNode }) {
  const ticked = useTicked(formId);
  return (
    <form id={formId} method="post" action={action} className="mb-3 flex flex-wrap items-center gap-3 rounded-lg border bg-card px-3 py-2">
      <input type="hidden" name="back" value={back} />
      <p role="status" className="min-w-28 text-sm font-medium">
        {ticked ? `${ticked.count} selected` : "With ticked rows:"}
      </p>
      {children}
    </form>
  );
}

/**
 * A box that takes focus when it appears, such as an "Are you sure?" question. It scrolls its top into
 * view below the sticky top bar, even when the box is taller than the window (WCAG 2.4.11).
 */
export function FocusOnShow({ labelledBy, className, children }: { labelledBy: string; className?: string; children: ReactNode }) {
  const area = useRef<HTMLElement>(null);
  useEffect(() => {
    const box = area.current;
    if (!box) return;
    // Something inside took focus first, such as a refused form's error summary: leave it there.
    if (box.contains(document.activeElement)) return;
    box.focus({ preventScroll: true });
    box.scrollIntoView({ block: "start" });
  }, []);
  return (
    <section ref={area} tabIndex={-1} aria-labelledby={labelledBy} className={["scroll-mt-20", className].filter(Boolean).join(" ")}>
      {children}
    </section>
  );
}
