"use client";

import { useSyncExternalStore } from "react";

const subscribe = () => () => {};

/** True once the browser runs the screen's JavaScript: false in the server's HTML and while it is shown without JavaScript. */
export function useHydrated() {
  return useSyncExternalStore(
    subscribe,
    () => true,
    () => false,
  );
}
