"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { cn } from "@/admin/ui/utils";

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
 * for each action. With JavaScript it shows only while a row is ticked, floating at the foot of the window; `ticked` rows (such as those of
 * an "Are you sure?" just cancelled) start ticked. Without JavaScript it always shows, the count isn't
 * shown, and sending with nothing ticked is refused.
 */
export function BulkBar({ formId, action, back, ticked: keep = [], children }: { formId: string; action: string; back: string; ticked?: readonly string[]; children: ReactNode }) {
  const ticked = useTicked(formId);
  const kept = keep.join(",");
  useEffect(() => {
    if (!kept) return;
    const ids = new Set(kept.split(","));
    for (const box of rowBoxes(formId)) if (ids.has(box.value)) box.checked = true;
    document.dispatchEvent(new Event("change"));
  }, [formId, kept]);
  const hidden = ticked !== null && ticked.count === 0;
  const bar = useRef<HTMLFormElement>(null);
  // Fields reached by focus stop above the floating bar, however many lines it wraps to (WCAG 2.4.11; admin.css).
  useEffect(() => {
    const form = bar.current;
    if (!form || hidden || !ticked) return;
    const root = document.documentElement;
    const observer = new ResizeObserver(() => root.style.setProperty("--bulk-bar-height", `${form.offsetHeight + 32}px`));
    observer.observe(form);
    return () => {
      observer.disconnect();
      root.style.removeProperty("--bulk-bar-height");
    };
  }, [hidden, ticked]);
  return (
    <>
      {/* One status that stays mounted, outside the bar, so screen readers hear the count change even as the bar hides. */}
      <p role="status" className="sr-only">
        {ticked ? `${ticked.count} selected` : ""}
      </p>
      <form
        ref={bar}
        id={formId}
        method="post"
        action={action}
        hidden={hidden || undefined}
        data-bulk-bar={ticked ? "floating" : "inline"}
        className={cn(
          "flex flex-wrap items-center gap-3 rounded-lg border bg-card px-3 py-2",
          // With JavaScript the bar floats over the foot of the window while rows are ticked, so ticking doesn't move the list.
          ticked ? "fixed inset-x-4 bottom-4 z-30 mx-auto max-w-3xl shadow-popover lg:left-[calc(var(--admin-sidebar-width)+2rem)]" : "mb-3",
        )}
      >
        <input type="hidden" name="back" value={back} />
        <p aria-hidden={ticked ? true : undefined} className="min-w-28 text-sm font-medium">
          {ticked ? `${ticked.count} selected` : "With ticked rows:"}
        </p>
        {children}
      </form>
    </>
  );
}

/**
 * A box that takes focus when it appears, such as an "Are you sure?" question. It scrolls its top into
 * view below the sticky top bar, even when the box is taller than the window (WCAG 2.4.11).
 */
export function FocusOnShow({ labelledBy, className, focus = true, children }: { labelledBy: string; className?: string; /** False to show the box without moving focus to it. */ focus?: boolean; children: ReactNode }) {
  const area = useRef<HTMLElement>(null);
  useEffect(() => {
    const box = area.current;
    if (!box || !focus) return;
    // Something inside took focus first, such as a refused form's error summary: leave it there.
    if (box.contains(document.activeElement)) return;
    box.focus({ preventScroll: true });
    box.scrollIntoView({ block: "start" });
  }, [focus]);
  return (
    <section ref={area} tabIndex={-1} aria-labelledby={labelledBy} className={["scroll-mt-20", className].filter(Boolean).join(" ")}>
      {children}
    </section>
  );
}
