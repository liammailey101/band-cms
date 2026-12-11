"use client";

import { useEffect, useRef, useState } from "react";
import { ANNOUNCEMENT_STORAGE_KEY } from "./announcement-key";

/** The announcement bar's Close button. It shows once its script runs, since closing needs one. */
export function AnnouncementDismiss({ storageKey }: { storageKey: string }) {
  const [enhanced, setEnhanced] = useState(false);
  const button = useRef<HTMLButtonElement>(null);
  useEffect(() => setEnhanced(true), []);
  if (!enhanced) return null;

  function close() {
    try {
      localStorage.setItem(ANNOUNCEMENT_STORAGE_KEY, storageKey);
    } catch {
      // Private browsing may refuse storage: the bar still closes on this Page.
    }
    const bar = button.current?.closest("aside");
    if (bar) bar.hidden = true;
    document.getElementById("main")?.focus();
  }

  return (
    <button ref={button} type="button" className="c-announcement-bar__close" aria-label="Close announcement" onClick={close}>
      <span aria-hidden="true">×</span>
    </button>
  );
}
