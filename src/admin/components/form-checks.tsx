"use client";

import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { CHECKS, counterOf, farFutureWarning, LIMITS, longBodyWarning, type CheckName } from "@/admin/forms/rules";
import type { ProblemMessages } from "@/admin/forms/problems";
import { WORKSPACE_ERROR_MESSAGES } from "@/admin/workspace-error";
import { ErrorSummary, type SummaryProblem } from "./error-summary";

type Props = {
  /** The prefix of the form's field ids, as given to SettingsFields: a field `venue` has id `<idPrefix>-venue`. */
  idPrefix: string;
  /** Problems the server found with the last attempt, from the address. */
  problems: SummaryProblem[];
  children: ReactNode;
};

export type Checked = HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement;

const WARNINGS = {
  "far-future": (value: string) => farFutureWarning(value.trim(), new Date()),
  "long-body": longBodyWarning,
} as const;

/** The message a field's rule gives for its value, or null when it passes. */
export function problemWith(element: Checked) {
  const check = element.dataset.check as CheckName | undefined;
  if (!check || !(check in CHECKS)) return null;
  const result = CHECKS[check](element.value);
  if (result.ok) return null;
  const own = element.dataset.messages ? (JSON.parse(element.dataset.messages) as ProblemMessages)[result.code] : undefined;
  return WORKSPACE_ERROR_MESSAGES[own ?? result.code];
}

/** Show or clear the message above a field, and point the field at it while it shows. */
function markField(element: Checked, message: string | null) {
  const errorId = `${element.id}-error`;
  const slot = document.getElementById(errorId);
  if (!slot) return;
  slot.textContent = message ?? "";
  slot.hidden = !message;
  const describedBy = (element.getAttribute("aria-describedby") ?? "").split(" ").filter((id) => id && id !== errorId);
  if (message) describedBy.unshift(errorId);
  if (describedBy.length > 0) element.setAttribute("aria-describedby", describedBy.join(" "));
  else element.removeAttribute("aria-describedby");
  if (message) element.setAttribute("aria-invalid", "true");
  else element.removeAttribute("aria-invalid");
  // The field's group gets the red left border, as when the server marks it.
  slot.parentElement?.toggleAttribute("data-invalid", Boolean(message));
}

function showWarning(element: Checked) {
  const kind = element.dataset.warn as keyof typeof WARNINGS | undefined;
  const slot = document.getElementById(`${element.id}-warning`);
  if (!kind || !slot || !(kind in WARNINGS)) return;
  const warning = WARNINGS[kind](element.value);
  slot.textContent = warning ?? "";
  slot.hidden = !warning;
}

/** "You have 12 characters remaining", amber near the limit and red past it, shown within 20% of the limit. The words, or null when the field has no counter or it is hidden. */
function updateCounter(element: Checked) {
  const kind = element.dataset.count as keyof typeof LIMITS | undefined;
  const counter = document.getElementById(`${element.id}-count`);
  if (!kind || !counter || !(kind in LIMITS)) return null;
  const { text, state, shown } = counterOf(kind, element.value.trim().length);
  // Empty while hidden: the field's description points at it, and a hidden element's words are still read.
  counter.textContent = shown ? text : "";
  counter.hidden = !shown;
  counter.dataset.state = state;
  return shown ? text : null;
}

/** How long typing pauses before a screen reader hears the count, so it is not read at every key. */
const COUNT_ANNOUNCE_DELAY_MS = 1000;

/**
 * Checks a form in the browser with the same rules the server uses: each field as you leave it,
 * and the whole form when it is sent, which is stopped with an error summary while anything is wrong.
 * Counters count down as you type. The server checks everything again.
 */
export function FormChecks({ idPrefix, problems: fromServer, children }: Props) {
  const [problems, setProblems] = useState(fromServer);
  const [attempt, setAttempt] = useState(0);
  const announcer = useRef<HTMLParagraphElement>(null);
  const announceTimer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const area = useRef<HTMLDivElement>(null);
  const fieldId = useCallback((field: string) => `${idPrefix}-${field}`, [idPrefix]);
  useEffect(() => () => clearTimeout(announceTimer.current), []);

  return (
    <>
      <ErrorSummary problems={problems} fieldId={fieldId} attempt={attempt} />
      <div
        ref={area}
        onBlur={(event) => {
          // Leaving a field for a submit button: the whole form is checked on submit. Marking the field
          // now would move the button out from under the pointer before the click lands.
          const next = event.relatedTarget;
          if (next instanceof HTMLButtonElement && next.type === "submit") return;
          const element = event.target as Checked;
          if (element.dataset?.check) markField(element, problemWith(element));
          if (element.dataset?.warn) showWarning(element);
        }}
        onInput={(event) => {
          const element = event.target as Checked;
          const count = element.dataset?.count ? updateCounter(element) : null;
          if (count) {
            clearTimeout(announceTimer.current);
            announceTimer.current = setTimeout(() => {
              if (announcer.current) announcer.current.textContent = count;
            }, COUNT_ANNOUNCE_DELAY_MS);
          }
          // A field marked wrong is re-checked as it is corrected, so the mark goes as soon as it is right.
          if (element.getAttribute("aria-invalid") === "true" && element.dataset.check) markField(element, problemWith(element));
        }}
        onSubmit={(event) => {
          const found: SummaryProblem[] = [];
          // Only the form being sent: other forms in the area (such as a Delete button) are not held up.
          const form = event.target as HTMLFormElement;
          for (const element of form.querySelectorAll<Checked>("[data-check]")) {
            const message = problemWith(element);
            markField(element, message);
            if (message) found.push({ field: element.name, message, id: element.id });
          }
          if (found.length === 0) return;
          event.preventDefault();
          setProblems(found);
          setAttempt((n) => n + 1);
        }}
      >
        {children}
        <p ref={announcer} aria-live="polite" className="sr-only" />
      </div>
    </>
  );
}
