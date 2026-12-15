"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

export type MenuLink = { label: string; href: string; current: boolean; shop: boolean; newTab?: boolean; search?: boolean };

/**
 * The header's navigation. On narrow screens it folds behind a Menu button
 * (a disclosure: `aria-expanded`, Escape closes it and returns focus to the
 * button). Without JavaScript, or until it loads, every link simply shows.
 *
 * As a full-screen menu, the open list covers the Page: the Page behind
 * doesn't scroll, and Tab stays within the menu and its Close button.
 * `alwaysFolded` keeps the Menu button at every width, not only on phones.
 */
export function HeaderMenu({ links, label, fullScreen = false, alwaysFolded = false }: { links: MenuLink[]; label: string; fullScreen?: boolean; alwaysFolded?: boolean }) {
  const [enhanced, setEnhanced] = useState(false);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const nav = useRef<HTMLElement>(null);
  const id = useId();
  useEffect(() => setEnhanced(true), []);

  const covering = fullScreen && open;
  useEffect(() => {
    if (!covering) return;
    // Folded at every width (a Menu-button-only header), the open menu always covers the Page.
    const narrow = window.matchMedia(alwaysFolded ? "all" : "(max-width: 47.99em)");
    const root = document.documentElement;
    const lock = () => (root.style.overflow = narrow.matches ? "hidden" : "");
    lock();
    narrow.addEventListener("change", lock);
    return () => {
      narrow.removeEventListener("change", lock);
      root.style.overflow = "";
    };
  }, [covering, alwaysFolded]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && open) {
      setOpen(false);
      button.current?.focus();
      return;
    }
    if (event.key === "Tab" && covering && button.current && getComputedStyle(button.current).display !== "none") {
      const stops = [...(nav.current?.querySelectorAll<HTMLElement>("button, a[href]") ?? [])];
      const first = stops[0];
      const last = stops[stops.length - 1];
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault();
        last?.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first?.focus();
      }
    }
  }

  return (
    <nav
      ref={nav}
      className={fullScreen ? "c-header__nav c-header__nav--full-screen" : "c-header__nav"}
      aria-label={label}
      onKeyDown={onKeyDown}
    >
      {enhanced ? (
        <button
          ref={button}
          type="button"
          className="c-header__toggle"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          {covering ? "Close" : "Menu"}
        </button>
      ) : null}
      <ul id={id} className="c-header__links" data-open={!enhanced || open ? "true" : "false"}>
        {links.map((link, i) => (
          <li key={i} className={`c-header__item${link.shop ? " c-header__item--shop" : ""}${link.search ? " c-header__item--search" : ""}`}>
            <a
              href={link.href}
              className={link.search ? "c-header__link c-header__link--search" : "c-header__link"}
              aria-current={link.current ? "page" : undefined}
              target={link.newTab ? "_blank" : undefined}
              rel={link.newTab ? "noopener" : undefined}
              onClick={() => setOpen(false)}
            >
              {link.search ? (
                <>
                  <svg className="c-header__search-icon" viewBox="0 0 24 24" aria-hidden="true" focusable="false">
                    <circle cx="10.5" cy="10.5" r="6.5" fill="none" stroke="currentColor" strokeWidth="2" />
                    <path d="M15.5 15.5 21 21" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                  <span className="c-header__search-label">{link.label}</span>
                </>
              ) : (
                link.label
              )}
              {link.newTab ? <span className="bc-visually-hidden"> (opens in a new tab)</span> : null}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
