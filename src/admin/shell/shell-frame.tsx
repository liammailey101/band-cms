"use client";

import { MenuIcon, XIcon } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";

/**
 * The signed-in admin's frame: sidebar, top bar and main area. From 1024px
 * the sidebar always shows; below that it opens over the page from the Menu
 * button and closes with Escape, its Close button, or by following a link.
 */
export function ShellFrame({ sidebar, topBar, children }: { sidebar: ReactNode; topBar: ReactNode; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    panel.current?.querySelector<HTMLElement>("a, button")?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);

  function close() {
    setOpen(false);
    menuButton.current?.focus();
  }

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[248px_minmax(0,1fr)]">
      {open ? <div className="fixed inset-0 z-30 bg-foreground/30 lg:hidden" aria-hidden="true" onClick={close} /> : null}
      <div
        ref={panel}
        id="admin-sidebar"
        className={`${open ? "fixed inset-y-0 left-0 z-40 flex w-[min(248px,85vw)] shadow-popover" : "hidden"} flex-col border-r bg-card lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-auto lg:shadow-none`}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("a")) setOpen(false);
        }}
      >
        {open ? (
          <button type="button" onClick={close} className="absolute top-3 right-3 inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted lg:hidden">
            <XIcon aria-hidden="true" className="size-[18px]" />
            <span className="sr-only">Close menu</span>
          </button>
        ) : null}
        {sidebar}
      </div>
      <div className="flex min-w-0 flex-col">
        <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b bg-card px-4 lg:px-8">
          <button
            ref={menuButton}
            type="button"
            aria-expanded={open}
            aria-controls="admin-sidebar"
            onClick={() => setOpen(true)}
            className="inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted lg:hidden"
          >
            <MenuIcon aria-hidden="true" className="size-[18px]" />
            <span className="sr-only">Menu</span>
          </button>
          {topBar}
        </header>
        <main id="main" className="mx-auto w-full max-w-[1180px] px-4 py-7 sm:px-8">
          {children}
        </main>
      </div>
    </div>
  );
}
