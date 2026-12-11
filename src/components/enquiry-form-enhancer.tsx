"use client";

import { useEffect, useRef, type ReactNode } from "react";

/** Long answers count their characters from this share of their limit. */
const COUNT_FROM = 0.9;

/**
 * What the Enquiry form does with JavaScript, over the form the server
 * rendered (which works without it):
 * - a question asked only for some answers to an earlier choice
 *   (`data-when`, `data-when-answers`) hides until one of them is chosen, and
 *   is disabled meanwhile, so the browser neither checks nor sends it;
 * - a choice list with option hints (`data-hints`) shows the chosen one's
 *   hint under it, read out as it changes;
 * - a long answer near its limit says how many characters it has.
 */
export function EnquiryFormEnhancer({ children }: { children: ReactNode }) {
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const root = box.current;
    if (!root) return;

    function update() {
      for (const field of root!.querySelectorAll<HTMLElement>("[data-when]")) {
        const choice = root!.querySelector<HTMLSelectElement>(`select[name="answer-${field.dataset.when}"]`);
        const answers = JSON.parse(field.dataset.whenAnswers ?? "[]") as string[];
        const asked = !!choice && answers.includes(choice.value);
        field.hidden = !asked;
        for (const control of field.querySelectorAll<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>("input, textarea, select")) control.disabled = !asked;
        // The question shows only when it applies, so the words saying when are not needed.
        const when = field.querySelector<HTMLElement>(".c-enquiry-form__when");
        if (when) when.hidden = true;
      }
      for (const select of root!.querySelectorAll<HTMLSelectElement>("select[data-hints]")) {
        const hints = JSON.parse(select.dataset.hints ?? "{}") as Record<string, string>;
        const shown = document.getElementById(`${select.id}-choice-hint`);
        if (shown) shown.textContent = hints[select.value] ?? "";
      }
      for (const area of root!.querySelectorAll<HTMLTextAreaElement>("textarea[maxlength]")) {
        let count = area.parentElement?.querySelector<HTMLElement>(".c-enquiry-form__count");
        const near = area.value.length >= area.maxLength * COUNT_FROM;
        if (near && !count) {
          count = document.createElement("p");
          count.className = "c-enquiry-form__count";
          count.setAttribute("aria-live", "polite");
          area.after(count);
        }
        if (count) {
          count.hidden = !near;
          count.textContent = `${area.value.length.toLocaleString("en-GB")} / ${area.maxLength.toLocaleString("en-GB")} characters`;
        }
      }
    }

    update();
    root.addEventListener("input", update);
    root.addEventListener("change", update);
    return () => {
      root.removeEventListener("input", update);
      root.removeEventListener("change", update);
    };
  }, []);

  return <div ref={box}>{children}</div>;
}
