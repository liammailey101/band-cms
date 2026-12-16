import { WorkingButton } from "@/admin/components/working-button";
import { Badge } from "@/admin/ui/badge";
import { STEP_SUGGESTION_MAX_LENGTH } from "@/ai/design-steps";
import { plainFailure } from "@/ai/page-checks";
import { formatSiteDateTime } from "@/content/dates";
import type { DesignCheck } from "@/db/schema";

/** What the screens say after the check is run by hand. */
export const CHECKED = {
  passed: "Checked: no accessibility problems found.",
  failed: "Checked: there are accessibility problems to fix. They're listed below.",
  unchecked: "The accessibility check couldn't run. Try again in a minute; if it keeps happening, tell us.",
} as const;

/** Fixing what the check found, as a suggestion the creator can act on. */
function fixSuggestion(check: DesignCheck) {
  return `Fix these accessibility problems: ${check.failures.map(plainFailure).join(" ")}`.slice(0, STEP_SUGGESTION_MAX_LENGTH);
}

/**
 * The design's last accessibility check (#213): WCAG 2.2 AA at desktop and
 * phone width on each Page. While anything fails, or CSS changed since, the
 * Pages and Theme can't be published. Shown on the Refine with AI screen and
 * the Look screen (#298); `stepAction` (where the creator takes a step) offers
 * to have the creator fix what failed.
 */
export function DesignCheckPanel({
  check,
  checkAction,
  stepAction,
  working,
  headingLevel = "h3",
}: {
  check: DesignCheck | null;
  checkAction: string;
  stepAction: string | null;
  working: boolean;
  headingLevel?: "h2" | "h3";
}) {
  const when = check ? formatSiteDateTime(new Date(check.checkedAt)) : null;
  const Heading = headingLevel;
  return (
    <section id="design-check" aria-labelledby="design-check-heading" className="grid gap-3 rounded-md border p-3">
      <div className="flex flex-wrap items-center gap-2">
        <Heading id="design-check-heading" className="font-semibold">
          Accessibility check
        </Heading>
        {check?.state === "passed" ? <Badge variant="success">Passed</Badge> : check?.state === "failed" ? <Badge variant="destructive">{`${check.failures.length} to fix`}</Badge> : <Badge variant="muted">Not checked</Badge>}
      </div>
      {check?.state === "passed" ? (
        <p className="text-sm">{`No WCAG 2.2 AA problems found on any Page, at desktop or phone width, with sample content (${when}).`}</p>
      ) : check?.state === "failed" ? (
        <>
          <p className="text-sm">{`These were found (${when}). The Pages and the look can't be published until they're fixed:`}</p>
          <ul className="grid list-disc gap-1 pl-5 text-sm">
            {check.failures.map((failure) => (
              <li key={`${failure.path} ${failure.view} ${failure.rule}`}>{plainFailure(failure)}</li>
            ))}
          </ul>
        </>
      ) : (
        <p className="text-sm">
          {check
            ? "This design hasn't been checked as it is now (it changed since, or the check couldn't run), so it can't be published yet."
            : "Not checked yet. Run it to see any accessibility problems; a hand edit to the CSS must pass it before it is published."}
        </p>
      )}
      {working ? null : (
        <div className="flex flex-wrap gap-2">
          {check?.state === "failed" && stepAction ? (
            <form method="post" action={stepAction} encType="multipart/form-data">
              <input type="hidden" name="suggestion" value={fixSuggestion(check)} />
              <WorkingButton working="Working on it. This can take a minute or two; keep this page open.">Ask the creator to fix these</WorkingButton>
            </form>
          ) : null}
          <form method="post" action={checkAction}>
            <WorkingButton variant="outline" working="Checking every Page. This can take a minute.">
              {check && check.state !== "unchecked" ? "Check again" : "Run the check"}
            </WorkingButton>
          </form>
        </div>
      )}
    </section>
  );
}
