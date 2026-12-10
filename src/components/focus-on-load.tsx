"use client";

import { useEffect, useRef, type ReactNode } from "react";

/**
 * A message shown after a form posts and the Page reloads, such as "Check
 * your email". Screen readers don't announce a message already on the page
 * when it loads, so focus moves to it and it is read out.
 */
export function FocusOnLoad({ id, className, children }: { id?: string; className: string; children: ReactNode }) {
  const ref = useRef<HTMLParagraphElement>(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);
  return (
    <p ref={ref} id={id} className={className} tabIndex={-1}>
      {children}
    </p>
  );
}
