import Link from "next/link";
import { FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { problemsFromQuery } from "@/admin/forms/problems";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { InspirationItem, NoteField, TagsField } from "@/admin/wizard/inspiration-parts";
import { WizardFrame } from "@/admin/wizard/wizard-frame";
import { loadWizard, wizardMetadata, type WizardPageProps } from "@/admin/wizard/wizard-page";
import { getDb } from "@/db/client";
import { WIZARD_IMAGES_MAX, wizardInspiration } from "@/wizard/inspiration";

export const generateMetadata = ({ searchParams }: Pick<WizardPageProps, "searchParams">) => wizardMetadata("images", searchParams);

/** Images the Designer likes (posters, artwork, other bands' photos), one at a time, each with a note and tags. Inspiration only. */
export default async function WizardImagesStep({ params, searchParams }: WizardPageProps) {
  const { wizard, base } = await loadWizard(params);
  const query = await searchParams;
  const problems = problemsFromQuery(query);
  const errorOf = (field: string) => problems.find((p) => p.field === field)?.message;
  const { images } = await wizardInspiration(getDb(), wizard.id);
  const left = WIZARD_IMAGES_MAX - images.length;
  const stepPath = `${base}/new-site/${wizard.id}`;
  return (
    <WizardFrame
      base={base}
      wizard={wizard}
      step="images"
      intro="Up to five images with a look you like: posters, artwork, album covers, other bands' photos. They're for inspiration only and never go on the Site. Optional."
    >
      <div className="grid gap-6">
        {query.added && !problems.length ? <Notice>Image added.</Notice> : null}
        {images.length ? (
          <ul className="grid gap-3" aria-label="Images added">
            {images.map((image) => (
              <InspirationItem key={image.id} note={image.note} tags={image.tags} removeAction={`${stepPath}/images/${image.id}/remove`} name={image.filename}>
                <div className="flex items-center gap-3">
                  {/* Decorative: the file name beside it says which image it is. */}
                  <img src={`${stepPath}/images/${image.id}`} alt="" className="size-16 rounded-md object-cover" />
                  <span className="truncate font-medium">{image.filename}</span>
                </div>
              </InspirationItem>
            ))}
          </ul>
        ) : null}
        {left > 0 ? (
          <FormChecks idPrefix="wizard" problems={problems}>
            <form method="post" action={`${stepPath}/images/save`} encType="multipart/form-data" noValidate className="grid gap-6 rounded-md border p-4">
              <h2 className="text-lg font-semibold">{images.length ? "Add another image" : "Add an image"}</h2>
              <div data-invalid={errorOf("image") ? "" : undefined} className={FIELD_GROUP}>
                <Label htmlFor="wizard-image">Image</Label>
                <p id="wizard-image-hint" className="text-sm text-muted-foreground">
                  {`PNG, JPEG, WebP or GIF, up to 5 MB. You can add ${left} more.`}
                </p>
                {errorOf("image") ? (
                  <p id="wizard-image-error" className="text-sm font-medium text-destructive">
                    {errorOf("image")}
                  </p>
                ) : null}
                <input
                  id="wizard-image"
                  name="image"
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  aria-describedby={[errorOf("image") ? "wizard-image-error" : "", "wizard-image-hint"].filter(Boolean).join(" ")}
                  aria-invalid={errorOf("image") ? true : undefined}
                  className="text-sm"
                />
              </div>
              <NoteField about="this image" error={errorOf("note")} />
              <TagsField error={errorOf("tags")} />
              <Button type="submit" variant="secondary" className="justify-self-start">
                Add this image
              </Button>
            </form>
          </FormChecks>
        ) : (
          <p className="text-sm text-muted-foreground">That&apos;s five images, the most a brief can have. Remove one to add another.</p>
        )}
        <Button asChild className="justify-self-start">
          <Link href={`${stepPath}/links`}>Continue to sites you like</Link>
        </Button>
      </div>
    </WizardFrame>
  );
}
