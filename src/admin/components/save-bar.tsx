"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { problemWith, type Checked } from "./form-checks";

type Props = {
  /** The form's buttons: Save draft, Preview, Publish, as the form allows. */
  children: ReactNode;
  /** Where to save the form to its Draft by script (a Content item's `save` route), about 2 seconds after typing stops. Leave out for forms whose saves go live. */
  autosave?: string;
};

/** How long typing must pause before the form is saved to its Draft. */
const AUTOSAVE_AFTER_MS = 2000;
/** How often the form is looked at for changes: every widget (editor, media picker, tags) changes it its own way, so it is compared, not listened to. */
const LOOK_EVERY_MS = 500;
/** The header the save routes answer in JSON for (AUTOSAVE_HEADER in src/admin/content-routes.ts). */
const AUTOSAVE_HEADER = "x-bc-autosave";

/** The form's values, to tell whether anything changed. A chosen file counts by name and size. */
function valuesOf(form: HTMLFormElement): string {
  return JSON.stringify([...new FormData(form)].map(([name, value]) => [name, typeof value === "string" ? value : `${value.name}:${value.size}`]));
}

function hasChosenFile(form: HTMLFormElement): boolean {
  return [...form.querySelectorAll<HTMLInputElement>('input[type="file"]')].some((input) => (input.files?.length ?? 0) > 0);
}

/** The first rule a field breaks, as its message; autosave waits until there is none. */
function firstProblem(form: HTMLFormElement): string | null {
  for (const element of form.querySelectorAll<Checked>("[data-check]")) {
    const message = problemWith(element);
    if (message) return message;
  }
  return null;
}

const timeNow = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "Europe/London" });

/**
 * The bar at the bottom of a form, always in view: its buttons and how its changes stand. With
 * `autosave`, changes go to the Draft by themselves, never live. Leaving the page (a link, closing the
 * tab, another form on the page) with changes not saved asks first.
 */
export function SaveBar({ children, autosave }: Props) {
  const bar = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("");

  useEffect(() => {
    const form = bar.current?.closest("form");
    if (!form) return;
    let saved = valuesOf(form);
    let seen = saved;
    let changedAt = 0;
    let saving = false;
    let leaving = false;
    let refused: string | null = null;
    let touched = false;
    const unsaved = () => !leaving && valuesOf(form) !== saved;

    // Widgets set their starting values as the page's script starts: those are not changes.
    const settle = setTimeout(() => {
      if (!touched) saved = seen = valuesOf(form);
    }, 1000);
    const touch = () => {
      touched = true;
    };

    async function save(values: string) {
      saving = true;
      setStatus("Saving to Draft…");
      try {
        const response = await fetch(autosave!, { method: "POST", body: new FormData(form!), headers: { [AUTOSAVE_HEADER]: "1" }, credentials: "same-origin" });
        const answer = (response.headers.get("content-type") ?? "").includes("json") ? ((await response.json()) as { saved?: boolean; message?: string }) : null;
        if (response.ok && answer?.saved) {
          saved = values;
          setStatus(`Saved to Draft at ${timeNow()}`);
        } else {
          refused = values;
          setStatus(answer?.message ? `Not saved to Draft: ${answer.message}` : "Not saved to Draft. You may have been signed out: use Save draft.");
        }
      } catch {
        refused = values;
        setStatus("Not saved to Draft: no connection. It will try again when you make a change, or use Save draft.");
      } finally {
        saving = false;
      }
    }

    const look = setInterval(() => {
      const values = valuesOf(form);
      if (values !== seen) {
        seen = values;
        changedAt = Date.now();
        return;
      }
      if (!autosave || saving || leaving || values === saved || values === refused) return;
      if (Date.now() - changedAt < AUTOSAVE_AFTER_MS || hasChosenFile(form)) return;
      const problem = firstProblem(form);
      if (problem) {
        refused = values;
        setStatus(`Not saved to Draft yet: ${problem}`);
        return;
      }
      void save(values);
    }, LOOK_EVERY_MS);

    // Sending this form is saving: no question. Sending another form on the page leaves it.
    const sent = (event: SubmitEvent) => {
      if (event.target === form && !event.defaultPrevented) leaving = true;
    };
    const beforeUnload = (event: BeforeUnloadEvent) => {
      if (!unsaved()) return;
      event.preventDefault();
      event.returnValue = "";
    };
    // Links inside the admin change the page without unloading it, so they ask here.
    const click = (event: MouseEvent) => {
      const link = (event.target as Element | null)?.closest?.("a[href]");
      if (!(link instanceof HTMLAnchorElement) || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (link.target === "_blank" || link.hasAttribute("download") || link.getAttribute("href")?.startsWith("#")) return;
      if (unsaved() && !window.confirm("You have changes that aren't saved. Leave this page?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    };
    form.addEventListener("input", touch);
    form.addEventListener("keydown", touch);
    // Submit runs after FormChecks has had its say (it may stop the send).
    document.addEventListener("submit", sent);
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", click, true);
    return () => {
      clearTimeout(settle);
      clearInterval(look);
      form.removeEventListener("input", touch);
      form.removeEventListener("keydown", touch);
      document.removeEventListener("submit", sent);
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", click, true);
    };
  }, [autosave]);

  return (
    <div ref={bar} className="save-bar sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center gap-3 border-t border-border bg-background/95 px-4 py-3 backdrop-blur">
      <div className="flex flex-wrap gap-3">{children}</div>
      <p role="status" className="text-sm text-muted-foreground">
        {status}
      </p>
    </div>
  );
}
