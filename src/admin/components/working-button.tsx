"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { Button } from "../ui/button";

/**
 * A submit button for a form whose answer takes a while (such as the AI site
 * creator's). Once the form really goes (no check stopped it), the button
 * can't be pressed again and a polite status line says what is happening,
 * so a long wait can't send the form twice.
 */
export function WorkingButton({ children, working, variant }: { children: ReactNode; working: string; variant?: "default" | "secondary" | "outline" }) {
  const button = useRef<HTMLButtonElement>(null);
  const [sent, setSent] = useState(false);
  const going = useRef(false);

  useEffect(() => {
    const form = button.current?.form;
    if (!form) return;
    const onSubmit = (event: SubmitEvent) => {
      if (going.current) {
        event.preventDefault();
        return;
      }
      // Another handler (the form's checks) may stop the submit; only a submit that goes counts.
      setTimeout(() => {
        if (event.defaultPrevented) return;
        going.current = true;
        setSent(true);
      });
    };
    form.addEventListener("submit", onSubmit);
    // Back from the next page (bfcache), the form can be used again.
    const onShow = (event: PageTransitionEvent) => {
      if (!event.persisted) return;
      going.current = false;
      setSent(false);
    };
    window.addEventListener("pageshow", onShow);
    return () => {
      form.removeEventListener("submit", onSubmit);
      window.removeEventListener("pageshow", onShow);
    };
  }, []);

  return (
    <div className="flex flex-wrap items-center gap-3">
      <Button ref={button} type="submit" variant={variant} aria-disabled={sent || undefined}>
        {children}
      </Button>
      <p role="status" className="text-sm text-muted-foreground">
        {sent ? working : ""}
      </p>
    </div>
  );
}
