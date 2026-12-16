"use client";

import { MenuIcon, XIcon } from "lucide-react";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";

/** Whether two paths name the same screen, ignoring percent-encoding and a trailing slash. */
function samePath(a: string, b: string) {
  const plain = (path: string) => {
    let decoded = path;
    try {
      decoded = decodeURI(path);
    } catch {}
    return decoded.length > 1 ? decoded.replace(/\/+$/, "") : decoded;
  };
  return plain(a) === plain(b);
}

/** The width from which the sidebar always shows (Tailwind's lg). */
const WIDE = "(min-width: 1024px)";

/**
 * The signed-in admin's frame: sidebar, top bar and main area. From 1024px
 * the sidebar always shows; below that it opens over the page from the Menu
 * button as a modal: the rest of the page is inert, and Escape, its Close
 * button or following a link closes it, with focus back on Menu. A banner
 * (View as) sits in the sticky top bar, above the breadcrumb.
 */
export function ShellFrame({
  sidebar,
  topBar,
  banner,
  path,
  children,
}: {
  sidebar: ReactNode;
  topBar: ReactNode;
  banner?: ReactNode;
  /** The path the shell was drawn for (its menu's current item, its breadcrumb). */
  path?: string;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const pathname = usePathname();
  const router = useRouter();

  // Following a link draws only the new screen: the shell, a layout, keeps what it showed for the last
  // one. So once the address moves on, it is drawn again for it (its Artist, menu item and breadcrumb):
  // a second, small server render after each link followed inside the admin, the price of a shell that
  // never shows another screen's place. Paths are compared without encoding or a trailing slash.
  useEffect(() => {
    if (path && samePath(pathname, path) === false) router.refresh();
  }, [path, pathname, router]);
  const menuButton = useRef<HTMLButtonElement>(null);
  const panel = useRef<HTMLDivElement>(null);

  const restoreFocus = useRef(false);
  const header = useRef<HTMLElement>(null);

  // What sticks below the top bar (the editor toolbar, a form's side panel) needs its height, which the banner changes.
  useEffect(() => {
    const element = header.current;
    if (!element) return;
    const root = document.documentElement;
    const resized = new ResizeObserver(() => root.style.setProperty("--admin-header-height", `${element.offsetHeight}px`));
    resized.observe(element);
    return () => {
      resized.disconnect();
      root.style.removeProperty("--admin-header-height");
    };
  }, []);

  const close = useCallback((returnFocus: boolean) => {
    restoreFocus.current = returnFocus;
    setOpen(false);
  }, []);

  // Back on Menu once the page is no longer inert (focus can't land there before).
  useEffect(() => {
    if (!open && restoreFocus.current) {
      restoreFocus.current = false;
      menuButton.current?.focus();
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    // The skip link sits outside the shell (it serves signed-out screens too): it goes inert with the rest of the page.
    const skipLinks = document.querySelectorAll<HTMLElement>("[data-skip-link]");
    skipLinks.forEach((link) => (link.inert = true));
    panel.current?.querySelector<HTMLElement>("a, button")?.focus();
    const onKey = (event: KeyboardEvent) => {
      // A menu open inside the sidebar handles its own Escape first.
      if (event.key === "Escape" && !event.defaultPrevented) close(true);
    };
    // Widened past the phone layout: the sidebar shows anyway, so it is no longer a modal.
    const wide = window.matchMedia(WIDE);
    const onWide = () => {
      if (wide.matches) close(false);
    };
    document.addEventListener("keydown", onKey);
    wide.addEventListener("change", onWide);
    return () => {
      skipLinks.forEach((link) => (link.inert = false));
      document.removeEventListener("keydown", onKey);
      wide.removeEventListener("change", onWide);
    };
  }, [open, close]);

  return (
    <div className="min-h-screen lg:grid lg:grid-cols-[var(--admin-sidebar-width)_minmax(0,1fr)]">
      {open ? <div className="fixed inset-0 z-30 bg-foreground/30 lg:hidden" aria-hidden="true" onClick={() => close(true)} /> : null}
      <div
        ref={panel}
        id="admin-sidebar"
        role={open ? "dialog" : undefined}
        aria-modal={open ? true : undefined}
        aria-label={open ? "Menu" : undefined}
        className={`${open ? "fixed inset-y-0 left-0 z-40 flex w-[min(248px,85vw)] shadow-popover" : "hidden"} flex-col border-r bg-card lg:sticky lg:top-0 lg:flex lg:h-screen lg:w-auto lg:shadow-none`}
        onClick={(event) => {
          if ((event.target as HTMLElement).closest("a")) setOpen(false);
        }}
      >
        {open ? (
          <button
            type="button"
            onClick={() => close(true)}
            className="absolute top-3 right-3 z-10 inline-flex size-9 items-center justify-center rounded-md text-muted-foreground hover:bg-muted lg:hidden"
          >
            <XIcon aria-hidden="true" className="size-[18px]" />
            <span className="sr-only">Close menu</span>
          </button>
        ) : null}
        {sidebar}
      </div>
      <div className="flex min-w-0 flex-col" inert={open || undefined}>
        <header ref={header} className="sticky top-0 z-20 border-b bg-card">
          {banner}
          <div className="flex h-14 items-center gap-3 px-4 lg:px-8">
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
          </div>
        </header>
        <main id="main" className="mx-auto w-full max-w-[1180px] px-4 py-7 [overflow-wrap:anywhere] sm:px-8 [&_table]:[overflow-wrap:normal]">
          {children}
        </main>
      </div>
    </div>
  );
}
