"use client";

import { useEffect, useId, useRef, useState, type KeyboardEvent } from "react";

export type MenuLink = { label: string; href: string; current: boolean; shop: boolean };

/**
 * The header's navigation. On narrow screens it folds behind a Menu button
 * (a disclosure: `aria-expanded`, Escape closes it and returns focus to the
 * button). Without JavaScript, or until it loads, every link simply shows.
 */
export function HeaderMenu({ links, label }: { links: MenuLink[]; label: string }) {
  const [enhanced, setEnhanced] = useState(false);
  const [open, setOpen] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  const id = useId();
  useEffect(() => setEnhanced(true), []);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && open) {
      setOpen(false);
      button.current?.focus();
    }
  }

  return (
    <nav className="c-header__nav" aria-label={label} onKeyDown={onKeyDown}>
      {enhanced ? (
        <button
          ref={button}
          type="button"
          className="c-header__toggle"
          aria-expanded={open}
          aria-controls={id}
          onClick={() => setOpen(!open)}
        >
          Menu
        </button>
      ) : null}
      <ul id={id} className="c-header__links" data-open={!enhanced || open ? "true" : "false"}>
        {links.map((link, i) => (
          <li key={i} className={link.shop ? "c-header__item c-header__item--shop" : "c-header__item"}>
            <a href={link.href} className="c-header__link" aria-current={link.current ? "page" : undefined}>
              {link.label}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}
