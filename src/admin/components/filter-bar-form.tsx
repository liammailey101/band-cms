"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

/** How long typing in the search pauses before the list follows it. */
const SEARCH_DELAY_MS = 400;

/**
 * The filter bar's form. Without JavaScript it is a plain GET form. With it, menus apply as they
 * change and the search as typing pauses, replacing the address (so Back still works and nothing
 * reloads); empty settings and the usual sort are left out, and the list goes back to page 1.
 */
export function FilterBarForm({ action, label, usualSort, className, children }: { action: string; label: string; usualSort: string; className?: string; children: ReactNode }) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  useEffect(() => () => clearTimeout(timer.current), []);

  return (
    <form
      ref={form}
      method="get"
      action={action}
      role="search"
      aria-label={label}
      className={className}
      onSubmit={(event) => {
        event.preventDefault();
        clearTimeout(timer.current);
        const settings = new URLSearchParams();
        for (const [name, value] of new FormData(event.currentTarget)) {
          const text = String(value).trim();
          if (text && !(name === "sort" && text === usualSort)) settings.set(name, text);
        }
        router.replace(settings.size > 0 ? `${action}?${settings}` : action, { scroll: false });
      }}
      onChange={(event) => {
        if (event.target instanceof HTMLSelectElement) form.current?.requestSubmit();
      }}
      onInput={(event) => {
        if (!(event.target instanceof HTMLInputElement)) return;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => form.current?.requestSubmit(), SEARCH_DELAY_MS);
      }}
    >
      {children}
    </form>
  );
}
