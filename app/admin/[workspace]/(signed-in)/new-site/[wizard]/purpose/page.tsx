import { FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { problemsFromQuery } from "@/admin/forms/problems";
import { Button } from "@/admin/ui/button";
import { WizardFrame } from "@/admin/wizard/wizard-frame";
import { loadWizard, wizardMetadata, type WizardPageProps } from "@/admin/wizard/wizard-page";
import { SITE_PURPOSES } from "@/wizard/site-features";

export const generateMetadata = ({ searchParams }: Pick<WizardPageProps, "searchParams">) => wizardMetadata("purpose", searchParams);

/** Step 3: what the Site is for, which shapes its features and its layout. */
export default async function WizardPurposeStep({ params, searchParams }: WizardPageProps) {
  const { wizard, base, answered } = await loadWizard(params);
  const problems = problemsFromQuery(await searchParams);
  const error = problems.find((p) => p.field === "purpose")?.message;
  return (
    <WizardFrame base={base} wizardId={wizard.id} step="purpose" answered={answered} intro="This decides which features we suggest next and how the home page is laid out.">
      <FormChecks idPrefix="wizard-purpose" problems={problems}>
        <form method="post" action={`${base}/new-site/${wizard.id}/purpose/save`} noValidate className="grid gap-6">
          <fieldset data-invalid={error ? "" : undefined} className={FIELD_GROUP} aria-describedby={error ? "wizard-purpose-error" : undefined}>
            <legend className="mb-1 text-sm font-medium">What is the Site mainly for?</legend>
            {error ? (
              <p id="wizard-purpose-error" className="text-sm font-medium text-destructive">
                {error}
              </p>
            ) : null}
            {SITE_PURPOSES.map((purpose) => (
              <div key={purpose.id} className="flex items-start gap-2">
                <input
                  type="radio"
                  id={`wizard-purpose-${purpose.id}`}
                  name="purpose"
                  value={purpose.id}
                  defaultChecked={wizard.purpose === purpose.id}
                  aria-describedby={`wizard-purpose-${purpose.id}-hint`}
                  className="mt-1 size-4 accent-primary"
                />
                <div>
                  <label htmlFor={`wizard-purpose-${purpose.id}`} className="font-medium">
                    {purpose.label}
                  </label>
                  <p id={`wizard-purpose-${purpose.id}-hint`} className="text-sm text-muted-foreground">
                    {purpose.hint}
                  </p>
                </div>
              </div>
            ))}
          </fieldset>
          <Button type="submit" className="justify-self-start">
            Save and continue to features
          </Button>
        </form>
      </FormChecks>
    </WizardFrame>
  );
}
