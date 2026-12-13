"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";

/** Set while following a link in place; module-wide, as the player may be put in place afresh with the new Page. */
const moved = { current: false };

/**
 * Keeps audio playing while a visitor moves between a Site's Pages (#185).
 * Site links are ordinary links, which load a whole new page and so would
 * stop the audio. While `active` (something is loaded in the Audio player),
 * a click on a link to another Page of the same Site is followed in place
 * instead: the page's content changes, the audio element carries on. Focus
 * then moves to the new Page's main content, and the page title changes (which
 * Next.js announces to screen readers), as a whole new page would.
 *
 * Left as ordinary links: other sites, new tabs or windows (modifier keys,
 * `target`), downloads, `/_…` addresses (sign-in, media, forms' endpoints)
 * and links within the same page.
 */
export function useKeepPlayingAcrossPages(active: boolean) {
  const router = useRouter();
  const pathname = usePathname();
  const search = useSearchParams();

  useEffect(() => {
    if (!active) return;
    function onClick(event: MouseEvent) {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement)) return;
      const href = followInPlace(link, window.location);
      if (!href) return;
      event.preventDefault();
      // A link to the Page already shown changes nothing to move focus for.
      moved.current = href.split("#")[0] !== `${window.location.pathname}${window.location.search}`;
      router.push(href);
    }
    document.addEventListener("click", onClick);
    return () => document.removeEventListener("click", onClick);
  }, [active, router]);

  // After moving in place: to the new Page's main content, as on a new page load (focus would otherwise stay on a link that is gone).
  useEffect(() => {
    if (!moved.current) return;
    // The new Page's content may be put in place a little after the address changes, replacing the element
    // focused: keep focus on the main content for the next few frames, unless the visitor moves it.
    let frames = 0;
    let frame = 0;
    const settle = () => {
      const main = document.getElementById("main");
      if (main && (document.activeElement === document.body || document.activeElement === null || frames === 0)) main.focus({ preventScroll: true });
      if (++frames < 30) frame = requestAnimationFrame(settle);
      else moved.current = false;
    };
    frame = requestAnimationFrame(settle);
    return () => cancelAnimationFrame(frame);
  }, [pathname, search]);
}

/** The address to follow in place, or null to leave the link to the browser. */
export function followInPlace(link: Pick<HTMLAnchorElement, "href" | "target" | "hasAttribute">, here: Pick<Location, "origin" | "pathname" | "search">) {
  if ((link.target && link.target !== "_self") || link.hasAttribute("download")) return null;
  let url: URL;
  try {
    url = new URL(link.href);
  } catch {
    return null;
  }
  if (url.origin !== here.origin || url.pathname.startsWith("/_")) return null;
  // Only the #part changes: the browser scrolls there itself.
  if (url.pathname === here.pathname && url.search === here.search && url.hash) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}
