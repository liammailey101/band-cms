import Link from "next/link";
import { Field, FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { problemsFromQuery } from "@/admin/forms/problems";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { InspirationItem, NoteField, TagsField } from "@/admin/wizard/inspiration-parts";
import { WizardFrame } from "@/admin/wizard/wizard-frame";
import { loadWizard, wizardMetadata, type WizardPageProps } from "@/admin/wizard/wizard-page";
import { getDb } from "@/db/client";
import { WIZARD_LINKS_MAX, waitingShotsField, wizardInspiration } from "@/wizard/inspiration";

export const generateMetadata = ({ searchParams }: Pick<WizardPageProps, "searchParams">) => wizardMetadata("links", searchParams);

const SCREENSHOT_TYPES = "image/png,image/jpeg,image/webp,image/gif";

/**
 * Sites the Designer likes, one at a time, each with a note and tags; Band CMS
 * screenshots each one. One may be the Artist's own current site, to match.
 */
export default async function WizardLinksStep({ params, searchParams }: WizardPageProps) {
  const { wizard, base } = await loadWizard(params);
  const query = await searchParams;
  const problems = problemsFromQuery(query);
  const errorOf = (field: string) => problems.find((p) => p.field === field)?.message;
  const { links } = await wizardInspiration(getDb(), wizard.id);
  const left = WIZARD_LINKS_MAX - links.length;
  const hasOwnSite = links.some((l) => l.ownSite);
  const stepPath = `${base}/new-site/${wizard.id}`;
  const hostOf = (url: string) => URL.parse(url)?.hostname ?? url;
  return (
    <WizardFrame
      base={base}
      wizard={wizard}
      step="links"
      intro="Up to five websites with a look you like. We take screenshots of each for the AI site creator, for inspiration only: nothing is copied from them. Optional."
    >
      {wizard.siteName && !hasOwnSite ? (
        <p className="mb-6 rounded-md border p-3 text-sm">{`To keep ${wizard.siteName}'s look on the new Page wireframes, add its address (or your old site's) and tick that it's your own site: the creator then re-creates that look instead of offering three new ones.`}</p>
      ) : null}
      <div className="grid gap-6">
        {query.added && !problems.length ? <Notice>Site added.</Notice> : null}
        {query.waiting && !problems.length ? <Notice>Site added, but we couldn&apos;t take screenshots of it. Upload some below, or carry on without it.</Notice> : null}
        {links.length ? (
          <ul className="grid gap-3" aria-label="Sites added">
            {links.map((link) => (
              <InspirationItem key={link.id} note={link.note} tags={link.tags} removeAction={`${stepPath}/links/${link.id}/remove`} name={link.url}>
                <p className="flex flex-wrap items-center gap-2">
                  <span className="font-medium break-all">{link.url}</span>
                  {link.ownSite ? <Badge variant="outline">Our own site: match its look</Badge> : null}
                </p>
                {link.status === "left-out" ? (
                  <p className="text-sm text-muted-foreground">
                    {link.ownSite ? "Left out: we couldn't take screenshots of it, so the new Site can't match it. Remove it and add it again with your own screenshots." : "Left out: we couldn't take screenshots of it."}
                  </p>
                ) : null}
                {link.status === "waiting" ? (
                  <div className="mt-2 grid gap-3 rounded-md border border-dashed p-3">
                    <p className="text-sm">
                      {link.ownSite
                        ? "We couldn't take screenshots of this site. Many sites turn automatic visits away. Upload one or two of your own: without them, the new Site can't match it."
                        : "We couldn't take screenshots of this site. Many sites turn automatic visits away. Upload one or two of your own, or carry on without it."}
                    </p>
                    <form method="post" action={`${stepPath}/links/${link.id}/screenshots`} encType="multipart/form-data" className="grid gap-2" data-invalid={errorOf(waitingShotsField(link.id)) ? "" : undefined}>
                      <Label htmlFor={`wizard-${waitingShotsField(link.id)}`}>{`Screenshots of ${hostOf(link.url)} (up to 2)`}</Label>
                      {errorOf(waitingShotsField(link.id)) ? (
                        <p id={`wizard-${waitingShotsField(link.id)}-error`} className="text-sm font-medium text-destructive">
                          {errorOf(waitingShotsField(link.id))}
                        </p>
                      ) : null}
                      <input
                        id={`wizard-${waitingShotsField(link.id)}`}
                        name="screenshots"
                        type="file"
                        multiple
                        accept={SCREENSHOT_TYPES}
                        aria-describedby={errorOf(waitingShotsField(link.id)) ? `wizard-${waitingShotsField(link.id)}-error` : undefined}
                        aria-invalid={errorOf(waitingShotsField(link.id)) ? true : undefined}
                        className="text-sm"
                      />
                      <Button type="submit" variant="secondary" size="sm" className="justify-self-start">
                        Upload screenshots
                      </Button>
                    </form>
                    <form method="post" action={`${stepPath}/links/${link.id}/leave-out`}>
                      <Button type="submit" variant="link" size="sm" className="px-0">
                        Carry on without it<span className="sr-only">{` (${hostOf(link.url)})`}</span>
                      </Button>
                    </form>
                  </div>
                ) : null}
              </InspirationItem>
            ))}
          </ul>
        ) : null}
        {left > 0 ? (
          <FormChecks idPrefix="wizard" problems={problems}>
            <form method="post" action={`${stepPath}/links/save`} encType="multipart/form-data" noValidate className="grid gap-6 rounded-md border p-4">
              <h2 className="text-lg font-semibold">{links.length ? "Add another site" : "Add a site"}</h2>
              <Field id="wizard-url" name="url" type="url" label="Address" hint="The full address, such as https://www.example.com" error={errorOf("url")} autoComplete="url" />
              <NoteField about="this site" error={errorOf("note")} />
              <TagsField error={errorOf("tags")} />
              {hasOwnSite ? null : (
                <fieldset
                  id="wizard-ownSite"
                  tabIndex={-1}
                  data-invalid={errorOf("ownSiteConfirmed") ? "" : undefined}
                  aria-describedby={errorOf("ownSiteConfirmed") ? "wizard-ownSite-error" : undefined}
                  className={FIELD_GROUP}
                >
                  <legend className="mb-1 text-sm font-medium">Is this the Artist&apos;s own site?</legend>
                  {errorOf("ownSiteConfirmed") ? (
                    <p id="wizard-ownSite-error" className="text-sm font-medium text-destructive">
                      {errorOf("ownSiteConfirmed")}
                    </p>
                  ) : null}
                  <div className="flex items-start gap-2">
                    <input type="checkbox" id="wizard-own-site" name="ownSite" value="yes" aria-describedby="wizard-own-site-hint" className="mt-1 size-4 accent-primary" />
                    <div>
                      <Label htmlFor="wizard-own-site">This is our own site, match its look</Label>
                      <p id="wizard-own-site-hint" className="text-sm text-muted-foreground">
                        The new Site will look like this one instead of taking inspiration from it. Only one site can be marked.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-start gap-2">
                    <input type="checkbox" id="wizard-ownSiteConfirmed" name="ownSiteConfirmed" value="yes" className="mt-1 size-4 accent-primary" />
                    <Label htmlFor="wizard-ownSiteConfirmed">{`I confirm ${wizard.artistName || "the Artist"} owns this site and its design`}</Label>
                  </div>
                </fieldset>
              )}
              <div data-invalid={errorOf("screenshots") ? "" : undefined} className={FIELD_GROUP}>
                <Label htmlFor="wizard-screenshots">Your own screenshots (optional)</Label>
                <p id="wizard-screenshots-hint" className="text-sm text-muted-foreground">
                  Up to 2, PNG, JPEG, WebP or GIF. Leave empty and we&apos;ll take them ourselves.
                </p>
                {errorOf("screenshots") ? (
                  <p id="wizard-screenshots-error" className="text-sm font-medium text-destructive">
                    {errorOf("screenshots")}
                  </p>
                ) : null}
                <input
                  id="wizard-screenshots"
                  name="screenshots"
                  type="file"
                  multiple
                  accept={SCREENSHOT_TYPES}
                  aria-describedby={errorOf("screenshots") ? "wizard-screenshots-error wizard-screenshots-hint" : "wizard-screenshots-hint"}
                  aria-invalid={errorOf("screenshots") ? true : undefined}
                  className="text-sm"
                />
              </div>
              <Button type="submit" variant="secondary" className="justify-self-start">
                Add this site
              </Button>
            </form>
          </FormChecks>
        ) : (
          <p className="text-sm text-muted-foreground">That&apos;s five sites, the most a brief can have. Remove one to add another.</p>
        )}
        <Button asChild className="justify-self-start">
          {/* Matching the Artist's own site, there are no design questions. */}
          <Link href={`${stepPath}/${hasOwnSite ? "check" : "questions"}`}>{hasOwnSite ? "Continue to check your answers" : "Continue to design questions"}</Link>
        </Button>
      </div>
    </WizardFrame>
  );
}
