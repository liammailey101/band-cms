import Link from "next/link";
import type { ReactNode } from "react";
import { WIZARD_STEPS, type WizardStepId, type WizardView } from "@/wizard/site-wizards";

export const STEP_COUNT = WIZARD_STEPS.length;

/** "Step 3 of 6: What the Site is for": first in the page title and the heading (W3C multi-page forms). */
export function stepTitle(step: WizardStepId) {
  const index = WIZARD_STEPS.findIndex((s) => s.id === step);
  return `Step ${index + 1} of ${STEP_COUNT}: ${WIZARD_STEPS[index].label}`;
}

/** Where each step of a wizard is shown. */
export const stepHref = (base: string, wizardId: string | null, step: WizardStepId) => (wizardId ? `${base}/new-site/${wizardId}/${step}` : `${base}/new-site/artist`);

/**
 * One page of the New Site wizard: the step list (an ordered list; steps the
 * Designer can reach link to them, answered ones say so, the current one is
 * marked), then the step's heading with its number and the step's own form.
 * The list comes first in the reading order at every width, as it is drawn.
 */
export function WizardFrame({
  base,
  wizard,
  step,
  intro,
  children,
}: {
  base: string;
  /** The wizard so far; null before step 1 is first sent. */
  wizard: Pick<WizardView, "id" | "answered" | "reachable" | "siteName"> | null;
  step: WizardStepId;
  intro?: ReactNode;
  children: ReactNode;
}) {
  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-8 lg:grid-cols-[14rem_minmax(0,1fr)]">
      <nav aria-label="New Site steps">
        <ol className="grid gap-1 text-sm">
          {WIZARD_STEPS.map((s, i) => {
            const current = s.id === step;
            const done = Boolean(wizard?.answered.has(s.id)) && !current;
            const label = `${i + 1}. ${s.label}`;
            return (
              <li key={s.id}>
                {wizard && (current || wizard.reachable.has(s.id)) ? (
                  <Link
                    href={stepHref(base, wizard.id, s.id)}
                    aria-current={current ? "step" : undefined}
                    className={`block rounded-md px-2 py-1.5 ${current ? "bg-accent font-medium text-accent-foreground" : "text-foreground underline-offset-4 hover:underline"}`}
                  >
                    {label}
                    {done ? <span className="text-muted-foreground"> (done)</span> : null}
                  </Link>
                ) : (
                  <span aria-current={current ? "step" : undefined} className={`block px-2 py-1.5 ${current ? "rounded-md bg-accent font-medium" : "text-muted-foreground"}`}>
                    {label}
                    {current ? null : <span className="sr-only"> (answer the steps before it first)</span>}
                  </span>
                )}
              </li>
            );
          })}
        </ol>
        <p className="mt-4 px-2 text-sm text-muted-foreground">
          Your answers are saved at every step.{" "}
          <Link href={`${base}/new-site`} className="underline underline-offset-4">
            Leave and come back later
          </Link>
        </p>
      </nav>
      <div className="max-w-2xl">
        <p className="text-sm font-medium text-muted-foreground">{wizard?.siteName ? `Redesign ${wizard.siteName}` : "New Site"}</p>
        <h1 className="mt-1 text-3xl leading-[1.1] font-semibold">{stepTitle(step)}</h1>
        {intro ? <div className="mt-2 text-muted-foreground">{intro}</div> : null}
        <div className="mt-6">{children}</div>
      </div>
    </div>
  );
}
