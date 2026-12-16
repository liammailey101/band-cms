"use client";

import { useEffect, useRef, useState, type ReactNode } from "react";
import { AUTOSAVE_HEADER } from "../autosave";
import { problemWith, type Checked } from "./form-checks";

type Props = {
  /** The form's buttons: Save draft, Preview, Publish, as the form allows. */
  children: ReactNode;
  /** Where to save the form to its Draft by script (a Content item's `save` route), about 2 seconds after typing stops. Leave out for forms whose saves go live. */
  autosave?: string;
  /** Shown in the bar when there is no autosave and Staff should know why. */
  note?: string;
  /** Placement in the form's layout, such as spanning its columns. */
  className?: string;
};

/** How long typing must pause before the form is saved to its Draft. */
const AUTOSAVE_AFTER_MS = 2000;
/** How often the bar checks whether the form may have changed (cheap: a flag). */
const LOOK_EVERY_MS = 500;
/**
 * Every widget (editor, media picker, tags) changes the form its own way, so its values are compared, not
 * listened to: when an event or a change to the form's elements says they may differ (#157), and at least
 * this often in case a widget set a value without either.
 */
const COMPARE_AT_LEAST_EVERY_MS = 5000;
/** After sending the form, how long before the bar takes it that the page stayed (the send was stopped). */
const SEND_GIVES_UP_MS = 10_000;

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

const timeNow = () => new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" });

/**
 * The bar at the bottom of a form, always in view: its buttons and how its changes stand. With
 * `autosave`, changes go to the Draft by themselves, never live. Leaving the page (a link, closing the
 * tab, another form on the page) with changes not saved asks first. Screen readers hear results only
 * ("Saved to Draft at …", or why not), politely.
 */
export function SaveBar({ children, autosave, note, className }: Props) {
  const bar = useRef<HTMLDivElement>(null);
  const [status, setStatus] = useState("");
  const [busy, setBusy] = useState(false);

  // Keep the field in focus above the bar, however many rows it wraps to (WCAG 2.4.11).
  useEffect(() => {
    const element = bar.current;
    if (!element) return;
    const root = document.documentElement;
    const resized = new ResizeObserver(() => {
      root.style.scrollPaddingBottom = `${element.offsetHeight + 16}px`;
    });
    resized.observe(element);
    return () => {
      resized.disconnect();
      root.style.scrollPaddingBottom = "";
    };
  }, []);

  useEffect(() => {
    const form = bar.current?.closest("form");
    if (!form) return;
    /** The values the Draft holds; what the form last showed; when it last changed. */
    let saved = valuesOf(form);
    let shown = saved;
    let changedAt = 0;
    /** Values autosave was refused for (or skipped), so it doesn't try them again until something changes. */
    let refusedFor: string | null = null;
    let saving: Promise<void> | null = null;
    let sentAt = 0;
    // Until Staff touch the form, changes are widgets setting their starting values, not edits.
    let touched = false;
    const touch = () => {
      touched = true;
    };
    // Watching from now on: tests wait for this before typing.
    bar.current?.setAttribute("data-watching", "");
    const sending = () => Date.now() - sentAt < SEND_GIVES_UP_MS;
    const unsaved = () => !sending() && valuesOf(form) !== saved;

    function autosaveTo(url: string, values: string) {
      setBusy(true);
      saving = (async () => {
        try {
          const response = await fetch(url, { method: "POST", body: new FormData(form!), headers: { [AUTOSAVE_HEADER]: "1" }, credentials: "same-origin" });
          const answer = (response.headers.get("content-type") ?? "").includes("json") ? ((await response.json()) as { saved?: boolean; message?: string }) : null;
          if (response.ok && answer?.saved) {
            saved = values;
            setStatus(`Saved to Draft at ${timeNow()}`);
            return;
          }
          refusedFor = values;
          if (answer?.message) setStatus(`Not saved to Draft: ${answer.message}`);
          else if (response.redirected && new URL(response.url).pathname.endsWith("/sign-in")) setStatus("Not saved to Draft: you have been signed out. Copy anything you need, then sign in again.");
          else setStatus("Not saved to Draft: something went wrong. Use Save draft.");
        } catch {
          refusedFor = values;
          setStatus("Not saved to Draft: no connection. It will try again when you make a change, or use Save draft.");
        } finally {
          saving = null;
          setBusy(false);
        }
      })();
    }

    // Reading every value is the costly part on long forms, so only when something may have changed.
    let mayHaveChanged = false;
    let comparedAt = Date.now();
    const markMayHaveChanged = () => {
      mayHaveChanged = true;
    };
    // Changes to the form's own elements, not to this bar (its status) inside it.
    const changes = new MutationObserver((records) => {
      if (records.some((record) => !bar.current?.contains(record.target))) markMayHaveChanged();
    });
    changes.observe(form, { subtree: true, childList: true, attributes: true, characterData: true });
    const look = setInterval(() => {
      const compare = !touched || mayHaveChanged || Date.now() - comparedAt >= COMPARE_AT_LEAST_EVERY_MS;
      if (compare) {
        mayHaveChanged = false;
        comparedAt = Date.now();
      }
      const values = compare ? valuesOf(form) : shown;
      if (!touched) {
        saved = shown = values;
        return;
      }
      if (values !== shown) {
        shown = values;
        changedAt = Date.now();
        return;
      }
      if (!autosave || saving || sending() || values === saved || values === refusedFor) return;
      if (Date.now() - changedAt < AUTOSAVE_AFTER_MS) return;
      refusedFor = values;
      if (hasChosenFile(form)) return setStatus("Not saved to Draft yet: a file is chosen. Use Save draft to send it.");
      const problem = firstProblem(form);
      if (problem) return setStatus(`Not saved to Draft yet: ${problem}`);
      autosaveTo(autosave, values);
    }, LOOK_EVERY_MS);

    // Sending this form is saving: no question. If an autosave is on its way, the form waits for it,
    // so the older autosave can't land after (and over) what is sent. Checks (FormChecks) run first.
    const sent = (event: SubmitEvent) => {
      if (event.target !== form || event.defaultPrevented) return;
      if (saving) {
        event.preventDefault();
        const submitter = event.submitter;
        void saving.then(() => form.requestSubmit(submitter instanceof HTMLButtonElement ? submitter : undefined));
        return;
      }
      // Sent to a new tab (Preview): this page stays. What it saved isn't known here, so the changes still
      // count as unsaved: autosave saves them again (harmless) and leaving still asks until it has.
      const submitter = event.submitter as HTMLButtonElement | HTMLInputElement | null;
      if (submitter?.formTarget === "_blank") return;
      sentAt = Date.now();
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
    const touchEvents = ["input", "change", "keydown", "pointerdown"] as const;
    const editEvents = ["input", "change"] as const;
    for (const name of touchEvents) form.addEventListener(name, touch);
    for (const name of editEvents) form.addEventListener(name, markMayHaveChanged);
    // On the document, after React's own submit handling (FormChecks may stop the send).
    document.addEventListener("submit", sent);
    window.addEventListener("beforeunload", beforeUnload);
    document.addEventListener("click", click, true);
    return () => {
      clearInterval(look);
      changes.disconnect();
      for (const name of touchEvents) form.removeEventListener(name, touch);
      for (const name of editEvents) form.removeEventListener(name, markMayHaveChanged);
      document.removeEventListener("submit", sent);
      window.removeEventListener("beforeunload", beforeUnload);
      document.removeEventListener("click", click, true);
    };
  }, [autosave]);

  return (
    <div ref={bar} className={`save-bar sticky bottom-0 z-20 -mx-4 flex flex-wrap items-center gap-3 border-t border-border bg-background/95 px-4 py-3 backdrop-blur ${className ?? ""}`}>
      <div className="flex flex-wrap gap-3">{children}</div>
      <p role="status" className="text-sm text-muted-foreground">
        {status || note}
      </p>
      {busy ? (
        <p aria-hidden="true" className="text-sm text-muted-foreground">
          Saving to Draft…
        </p>
      ) : null}
    </div>
  );
}
