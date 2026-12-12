"use client";

import { useEffect, useId, useRef } from "react";

/** A problem to list: its field, the message, and the id of the control to go to when it is not `<idPrefix>-<field>`. */
export type SummaryProblem = { field: string; message: string; id?: string };

const ERROR_PREFIX = "Error: ";

/**
 * The GOV.UK error summary: "There is a problem", then every problem as a link to its field.
 * It takes focus when it appears, so a refused save is the first thing read out, and the
 * page title starts "Error:" while it shows.
 */
export function ErrorSummary({
  problems,
  fieldId,
  attempt = 0,
}: {
  problems: SummaryProblem[];
  fieldId: (field: string) => string;
  /** Counts refused attempts in the browser, so the summary takes focus again even when the problems are the same. */
  attempt?: number;
}) {
  const box = useRef<HTMLDivElement>(null);
  const titleId = useId();
  const shown = problems.length > 0;
  // A new list of problems, or a new refused attempt, takes focus again; the same list re-rendered does not.
  const key = `${attempt}|${problems.map((p) => `${p.field}:${p.message}`).join("|")}`;

  useEffect(() => {
    if (!shown) return;
    box.current?.focus();
    if (!document.title.startsWith(ERROR_PREFIX)) document.title = `${ERROR_PREFIX}${document.title}`;
    return () => {
      if (document.title.startsWith(ERROR_PREFIX)) document.title = document.title.slice(ERROR_PREFIX.length);
    };
  }, [shown, key]);

  if (!shown) return null;
  return (
    <div
      ref={box}
      tabIndex={-1}
      aria-labelledby={titleId}
      data-error-summary=""
      className="mb-6 grid gap-3 rounded-lg border-2 border-destructive bg-card p-4 outline-none focus-visible:ring-[3px] focus-visible:ring-destructive/40"
    >
      <h2 id={titleId} className="text-lg font-semibold">
        There is a problem
      </h2>
      <ul className="grid gap-1.5">
        {problems.map((problem) => (
          <li key={`${problem.field}:${problem.message}`}>
            {problem.field ? (
              <a
                href={`#${problem.id ?? fieldId(problem.field)}`}
                className="font-medium text-destructive underline underline-offset-4"
                onClick={(event) => {
                  const target = document.getElementById(problem.id ?? fieldId(problem.field));
                  if (!target) return;
                  // Go to the field itself, with its label in view, as following the link alone does not focus it.
                  event.preventDefault();
                  const label = document.querySelector(`label[for="${CSS.escape(target.id)}"]`);
                  (label ?? target).scrollIntoView({ block: "start" });
                  target.focus({ preventScroll: true });
                }}
              >
                {problem.message}
              </a>
            ) : (
              <span className="font-medium text-destructive">{problem.message}</span>
            )}
          </li>
        ))}
      </ul>
    </div>
  );
}
