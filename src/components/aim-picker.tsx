"use client";

import { useEffect } from "react";

/**
 * In the refining screen's aiming preview (#212): a click on a part of the
 * Page aims the next suggestion at it instead of following links or sending
 * forms. The Component clicked (its `data-bc-aim` id) and the published
 * `c-` class of the part inside it go to the admin screen around this
 * preview, which may also say which to outline (when the Designer picks a
 * part from its list, or clears the aim). Messages go only to and from the
 * admin's own address.
 */

/** Marks messages between the aiming preview and the admin screen. */
export const AIM_SOURCE = "bc-aim";

/** A message between the aiming preview and the admin screen. */
export type AimMessage = { source: typeof AIM_SOURCE; componentId: string | null; part?: string | null };

const OUTLINE_CSS = `[data-bc-aim]{cursor:crosshair}
[data-bc-aim]:hover{outline:2px dashed #1d4ed8;outline-offset:-2px}
[data-bc-aim][data-bc-aimed]{outline:3px solid #1d4ed8;outline-offset:-3px;box-shadow:inset 0 0 0 5px #fff}`;

export function AimPicker({ platformDomain }: { platformDomain: string }) {
  useEffect(() => {
    const admin = `${location.protocol}//admin.${platformDomain}${location.port ? `:${location.port}` : ""}`;
    const style = document.createElement("style");
    style.textContent = OUTLINE_CSS;
    document.head.append(style);

    function outline(componentId: string | null) {
      for (const marked of document.querySelectorAll("[data-bc-aimed]")) marked.removeAttribute("data-bc-aimed");
      if (!componentId) return;
      const target = document.querySelector(`[data-bc-aim="${CSS.escape(componentId)}"]`);
      target?.setAttribute("data-bc-aimed", "");
      target?.scrollIntoView({ block: "nearest" });
    }

    function onClick(event: MouseEvent) {
      const clicked = event.target instanceof Element ? event.target : null;
      const component = clicked?.closest("[data-bc-aim]");
      // Nothing on the Page goes anywhere in this preview.
      event.preventDefault();
      event.stopPropagation();
      if (!clicked || !component) return;
      // The most specific published class between what was clicked and the Component itself.
      let part: string | null = null;
      for (let at: Element | null = clicked; at && !part; at = at === component ? null : at.parentElement) {
        part = [...at.classList].find((name) => name.startsWith("c-")) ?? null;
      }
      const componentId = component.getAttribute("data-bc-aim");
      outline(componentId);
      window.parent.postMessage({ source: AIM_SOURCE, componentId, part } satisfies AimMessage, admin);
    }

    function onMessage(event: MessageEvent) {
      if (event.origin !== admin || event.source !== window.parent || (event.data as AimMessage | null)?.source !== AIM_SOURCE) return;
      outline((event.data as AimMessage).componentId);
    }

    function onSubmit(event: SubmitEvent) {
      event.preventDefault();
    }

    document.addEventListener("click", onClick, true);
    document.addEventListener("submit", onSubmit, true);
    window.addEventListener("message", onMessage);
    return () => {
      document.removeEventListener("click", onClick, true);
      document.removeEventListener("submit", onSubmit, true);
      window.removeEventListener("message", onMessage);
      style.remove();
    };
  }, [platformDomain]);
  return null;
}
