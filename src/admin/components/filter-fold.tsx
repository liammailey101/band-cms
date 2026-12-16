"use client";

import { SlidersHorizontal } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { cn } from "@/admin/ui/utils";
import { Button } from "@/admin/ui/button";
import { useHydrated } from "./use-hydrated";

/**
 * A filter bar's secondary filters (Status, the list's own filters, Sort). On wider screens they sit in
 * line with the search. On phones, with JavaScript, they fold behind a "Filters (n)" button, n being how
 * many are in use, and open as a panel under it. Without JavaScript they always show.
 */
export function FilterFold({ inUse, folds, children }: { inUse: number; /** Whether there are any to fold. */ folds: boolean; children: ReactNode }) {
  const hydrated = useHydrated() && folds;
  const [open, setOpen] = useState(false);
  const id = useId();
  return (
    <>
      {hydrated ? (
        <Button type="button" variant="outline" className="sm:hidden" aria-expanded={open} aria-controls={id} onClick={() => setOpen(!open)}>
          <SlidersHorizontal aria-hidden="true" />
          {inUse > 0 ? `Filters (${inUse})` : "Filters"}
        </Button>
      ) : null}
      <div
        id={id}
        className={cn(
          "flex flex-wrap items-end gap-3 sm:contents",
          hydrated && "max-sm:w-full max-sm:rounded-lg max-sm:border max-sm:bg-card max-sm:p-3",
          hydrated && !open && "max-sm:hidden",
        )}
      >
        {children}
      </div>
    </>
  );
}
