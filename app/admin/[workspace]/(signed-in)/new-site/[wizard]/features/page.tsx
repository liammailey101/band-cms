import { redirect } from "next/navigation";
import { FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { problemsFromQuery } from "@/admin/forms/problems";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { WizardFrame } from "@/admin/wizard/wizard-frame";
import { loadWizard, wizardMetadata, type WizardPageProps } from "@/admin/wizard/wizard-page";
import { SITE_FEATURES } from "@/wizard/site-features";

export const generateMetadata = ({ searchParams }: Pick<WizardPageProps, "searchParams">) => wizardMetadata("features", searchParams);

/** Step 4: the features, ticked to start with from the purpose and the Artist's Content. */
export default async function WizardFeaturesStep({ params, searchParams }: WizardPageProps) {
  const { wizard, base, answered } = await loadWizard(params);
  // Suggestions come from the purpose: ask that first.
  if (!wizard.purpose) redirect(`${base}/new-site/${wizard.id}/purpose`);
  const problems = problemsFromQuery(await searchParams);
  const error = problems.find((p) => p.field === "features")?.message;
  const ticked = new Set<string>(wizard.features);
  return (
    <WizardFrame
      base={base}
      wizardId={wizard.id}
      step="features"
      answered={answered}
      intro={
        wizard.featuresChosen
          ? "Each ticked feature gets its pages and a place in the menu."
          : "We've ticked what this kind of Site usually has, and anything the Artist already has content for. Each ticked feature gets its pages and a place in the menu."
      }
    >
      <FormChecks idPrefix="wizard-features" problems={problems}>
        <form method="post" action={`${base}/new-site/${wizard.id}/features/save`} noValidate className="grid gap-6">
          <fieldset data-invalid={error ? "" : undefined} className={FIELD_GROUP} aria-describedby={error ? "wizard-features-error" : undefined}>
            <legend className="mb-1 text-sm font-medium">Which features should the Site have?</legend>
            {error ? (
              <p id="wizard-features-error" className="text-sm font-medium text-destructive">
                {error}
              </p>
            ) : null}
            {SITE_FEATURES.map((feature) => {
              const plus = "plus" in feature;
              return (
                <div key={feature.id} className="flex items-start gap-2">
                  <input
                    type="checkbox"
                    id={`wizard-feature-${feature.id}`}
                    name="features"
                    value={feature.id}
                    defaultChecked={ticked.has(feature.id)}
                    disabled={plus}
                    aria-describedby={`wizard-feature-${feature.id}-hint`}
                    className="mt-1 size-4 accent-primary"
                  />
                  <div>
                    <label htmlFor={`wizard-feature-${feature.id}`} className={plus ? "font-medium text-muted-foreground" : "font-medium"}>
                      {feature.label}
                    </label>
                    {plus ? (
                      <Badge variant="outline" className="ml-2">
                        Needs Plus
                      </Badge>
                    ) : null}
                    <p id={`wizard-feature-${feature.id}-hint`} className="text-sm text-muted-foreground">
                      {plus ? `${feature.hint} New Sites start on Standard: add this once the Site is on Plus.` : feature.hint}
                    </p>
                  </div>
                </div>
              );
            })}
          </fieldset>
          <Button type="submit" className="justify-self-start">
            Save and continue to your brief
          </Button>
        </form>
      </FormChecks>
    </WizardFrame>
  );
}
