"use client";

import type { ComponentProps, ReactNode } from "react";
import { Button } from "@/admin/ui/button";
import { useHydrated } from "./use-hydrated";

/**
 * A submit button needed only without JavaScript, such as a filter bar's Apply: with JavaScript the form
 * applies itself as its fields change, so the button is hidden (but kept, so Enter still sends the form).
 */
export function WithoutScriptButton(props: ComponentProps<typeof Button>) {
  const hydrated = useHydrated();
  return <Button {...props} hidden={hydrated || undefined} />;
}

/**
 * A form that, with JavaScript, sends itself as soon as one of its menus changes, such as Rows per page.
 * Without JavaScript it is a plain form with its own button.
 */
export function AutoSubmitForm({ children, ...props }: ComponentProps<"form"> & { children: ReactNode }) {
  return (
    <form
      {...props}
      onChange={(event) => {
        if (event.target instanceof HTMLSelectElement) event.currentTarget.requestSubmit();
      }}
    >
      {children}
    </form>
  );
}
