import { FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { problemsFromQuery } from "@/admin/forms/problems";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { WizardFrame } from "@/admin/wizard/wizard-frame";
import { loadWizard, wizardMetadata, type WizardPageProps } from "@/admin/wizard/wizard-page";
import { WIZARD_BRIEF_MAX_LENGTH } from "@/wizard/site-wizards";

export const generateMetadata = ({ searchParams }: Pick<WizardPageProps, "searchParams">) => wizardMetadata("brief", searchParams);

/** What a good brief covers: shown beside the box, never required. */
const GUIDANCE = [
  "Who the fans are, and what they come to the Site for",
  "Three words for how the Site should feel",
  "Colours or fonts the band already uses (logo, artwork, merch)",
  "Anything to avoid",
  "Anything the Site must have that the features didn't cover",
];

/** Step 5: the Designer's brief in their own words, with guidance on what to cover. Optional. */
export default async function WizardBriefStep({ params, searchParams }: WizardPageProps) {
  const { wizard, base, answered } = await loadWizard(params);
  const problems = problemsFromQuery(await searchParams);
  const error = problems.find((p) => p.field === "brief")?.message;
  return (
    <WizardFrame base={base} wizardId={wizard.id} step="brief" answered={answered} intro="Tell the designer about the band and the Site in your own words. Optional, but the more you say, the closer the first designs get.">
      <FormChecks idPrefix="wizard-brief" problems={problems}>
        <form method="post" action={`${base}/new-site/${wizard.id}/brief/save`} noValidate className="grid gap-6">
          <div data-invalid={error ? "" : undefined} className={FIELD_GROUP}>
            <Label htmlFor="wizard-brief">Your brief (optional)</Label>
            <div id="wizard-brief-hint" className="text-sm text-muted-foreground">
              <p>Things worth covering:</p>
              <ul className="mt-1 list-disc pl-5">
                {GUIDANCE.map((line) => (
                  <li key={line}>{line}</li>
                ))}
              </ul>
            </div>
            {error ? (
              <p id="wizard-brief-error" className="text-sm font-medium text-destructive">
                {error}
              </p>
            ) : null}
            <Textarea
              id="wizard-brief"
              name="brief"
              rows={10}
              maxLength={WIZARD_BRIEF_MAX_LENGTH}
              defaultValue={wizard.brief}
              aria-describedby={[error ? "wizard-brief-error" : "", "wizard-brief-hint"].filter(Boolean).join(" ")}
              aria-invalid={error ? true : undefined}
            />
          </div>
          <Button type="submit" className="justify-self-start">
            Save and check your answers
          </Button>
        </form>
      </FormChecks>
    </WizardFrame>
  );
}
