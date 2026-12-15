import { FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { problemsFromQuery } from "@/admin/forms/problems";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { PhotoThumbs } from "@/admin/wizard/photo-thumbs";
import { WizardFrame } from "@/admin/wizard/wizard-frame";
import { loadWizard, wizardMetadata, type WizardPageProps } from "@/admin/wizard/wizard-page";
import { WIZARD_PHOTOS_MAX } from "@/wizard/site-wizards";

export const generateMetadata = ({ searchParams }: Pick<WizardPageProps, "searchParams">) => wizardMetadata("photos", searchParams);

/** Step 2: up to five photos of the band for the Site itself, kept with the wizard until the Site is built. */
export default async function WizardPhotosStep({ params, searchParams }: WizardPageProps) {
  const { wizard, base, answered } = await loadWizard(params);
  const problems = problemsFromQuery(await searchParams);
  const error = problems.find((p) => p.field === "photos")?.message;
  const left = WIZARD_PHOTOS_MAX - wizard.photos.length;
  return (
    <WizardFrame
      base={base}
      wizardId={wizard.id}
      step="photos"
      answered={answered}
      intro={`Real photos of ${wizard.artistName || "the band"} for the Site, such as for the home page banner and the About page. The designer picks colours that suit them. Optional: without photos, previews show grey sample pictures.`}
    >
      <div className="grid gap-6">
        <PhotoThumbs base={base} wizardId={wizard.id} photos={wizard.photos} remove />
        <FormChecks idPrefix="wizard-photos" problems={problems}>
          <form method="post" action={`${base}/new-site/${wizard.id}/photos/save`} encType="multipart/form-data" noValidate className="grid gap-6">
            {left > 0 ? (
              <div data-invalid={error ? "" : undefined} className={FIELD_GROUP}>
                <Label htmlFor="wizard-photos">{wizard.photos.length ? `Add more photos (up to ${left} more)` : `Photos (up to ${WIZARD_PHOTOS_MAX})`}</Label>
                <p id="wizard-photos-hint" className="text-sm text-muted-foreground">
                  JPEG, PNG, WebP, GIF or AVIF, up to 10 MB each. Wide, sharp photos work best for banners.
                </p>
                {error ? (
                  <p id="wizard-photos-error" className="text-sm font-medium text-destructive">
                    {error}
                  </p>
                ) : null}
                <input
                  id="wizard-photos"
                  name="photos"
                  type="file"
                  multiple
                  accept="image/jpeg,image/png,image/webp,image/gif,image/avif"
                  aria-describedby={[error ? "wizard-photos-error" : "", "wizard-photos-hint"].filter(Boolean).join(" ")}
                  aria-invalid={error ? true : undefined}
                  className="text-sm"
                />
              </div>
            ) : (
              <p className="text-sm text-muted-foreground">{`That's the most photos a new Site can start with. Remove one to add another.`}</p>
            )}
            <Button type="submit" className="justify-self-start">
              Save and continue to what the Site is for
            </Button>
          </form>
        </FormChecks>
      </div>
    </WizardFrame>
  );
}
