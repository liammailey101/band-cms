"use client";

import { useRouter } from "next/navigation";
import { useEffect, useRef, type ReactNode } from "react";

/** How long typing in the search pauses before the list follows it. */
const SEARCH_DELAY_MS = 400;

/**
 * The filter bar's form. Without JavaScript it is a plain GET form. With it, menus apply as they
 * change and the search as typing pauses, without reloading; empty settings and the usual sort are left
 * out, and the list goes back to page 1.
 */
export function FilterBarForm({
  action,
  label,
  usualSort,
  shown,
  className,
  children,
}: {
  action: string;
  label: string;
  usualSort: string;
  /** The settings the list is showing, so the fields follow a chip, "Clear all" or Back. */
  shown: string;
  className?: string;
  children: ReactNode;
}) {
  const router = useRouter();
  const form = useRef<HTMLFormElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const typed = useRef(false);
  const sent = useRef<string | null>(null);
  const showing = useRef(shown);
  useEffect(() => () => clearTimeout(timer.current), []);
  useEffect(() => {
    const area = form.current;
    // Only when the list changes, never when the page first draws (which would take focus from the page).
    if (!area || shown === showing.current) return;
    showing.current = shown;
    // The bar's own change: its fields already say so (and may hold more typing since).
    if (shown === sent.current) {
      sent.current = null;
      return;
    }
    // Changed from outside the bar (a chip, Clear all, Back): show what the list now shows. A removed chip took focus with it, so it goes to the first field.
    // (Set directly: React applies a menu's defaultValue only when it first draws it.)
    const settings = new URLSearchParams(shown);
    for (const field of area.querySelectorAll<HTMLInputElement | HTMLSelectElement>("input[name]:not([type=hidden]), select[name]")) {
      field.value = settings.get(field.name) ?? (field.name === "sort" ? usualSort : "");
    }
    if (document.activeElement === document.body || document.activeElement === null) area.querySelector<HTMLElement>("input, select")?.focus();
  }, [shown, usualSort]);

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
        sent.current = settings.toString();
        const address = settings.size > 0 ? `${action}?${settings}` : action;
        // Typing replaces the address as it goes; a menu or Apply adds a step Back can return to.
        if (typed.current) router.replace(address, { scroll: false });
        else router.push(address, { scroll: false });
        typed.current = false;
      }}
      onChange={(event) => {
        if (event.target instanceof HTMLSelectElement) form.current?.requestSubmit();
      }}
      onInput={(event) => {
        if (!(event.target instanceof HTMLInputElement)) return;
        clearTimeout(timer.current);
        timer.current = setTimeout(() => {
          typed.current = true;
          form.current?.requestSubmit();
        }, SEARCH_DELAY_MS);
      }}
    >
      {children}
    </form>
  );
}
