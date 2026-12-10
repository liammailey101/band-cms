import type { Metadata } from "next";
import { Field } from "@/admin/components/field";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SelectField } from "@/admin/components/select-field";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { componentRegistry } from "@/components/registry";
import { getDb } from "@/db/client";
import { CUSTOM_CSS_MAX_LENGTH } from "@/themes/custom-css";
import { FONT_LIBRARY } from "@/themes/fonts";
import { themeForDesign } from "@/themes/themes";
import { tokensToForm, type TokenName } from "@/themes/tokens";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<{ error?: string; field?: string; detail?: string; saved?: string; unchanged?: string; published?: string; restored?: string }>;
};

export const metadata: Metadata = { title: "Theme" };

const NOTICES = {
  saved: "Saved as a new Theme version. Preview it, then publish to show it to visitors.",
  unchanged: "Nothing had changed, so no new version was saved.",
  published: "Theme published. Visitors now see it.",
  restored: "Earlier version restored as the newest. Publish to show it to visitors.",
} as const;

const FONT_OPTIONS = FONT_LIBRARY.map((font) => ({ value: font.id, label: font.family }));
const BUTTON_STYLES = [
  { value: "solid", label: "Solid (main colour fill)" },
  { value: "outline", label: "Outline (main colour border and text)" },
];

const COLOURS: { name: TokenName; label: string; hint: string }[] = [
  { name: "background", label: "Page background", hint: "Behind everything." },
  { name: "surface", label: "Panel background", hint: "Cards and boxed areas." },
  { name: "text", label: "Text", hint: "Must be readable on both backgrounds." },
  { name: "mutedText", label: "Quiet text", hint: "Dates and captions. Must be readable on both backgrounds." },
  { name: "primary", label: "Main colour", hint: "Buttons and highlights." },
  { name: "onPrimary", label: "Text on main colour", hint: "Button labels." },
  { name: "link", label: "Links", hint: "Also used for focus outlines. Must be readable on both backgrounds." },
];

/**
 * A Site's Theme: its design tokens, saved as versions. Saved changes show
 * only in previews until published. Designers of the Site's Artist and owners only.
 */
export default async function ThemeScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const theme = await themeForDesign(getDb(), staff, siteId).catch(notFoundOnRefusal);
  const values = tokensToForm(theme.tokens);
  const error = workspaceErrorMessage(query.error);
  const errorOn = (name: TokenName) => (error && query.field === name ? error : null);
  const lineNote = query.detail && /^\d+$/.test(query.detail) ? ` The problem is near line ${query.detail}.` : "";
  const cssError = error && query.field === "customCss" ? `${error}${lineNote}` : null;
  const notice = (Object.keys(NOTICES) as (keyof typeof NOTICES)[]).find((key) => query[key]);
  const base = adminPath(slug, `/sites/${siteId}/theme`);

  return (
    <>
      <PageHeader title={`${theme.site.name}: Theme`} back={{ href: adminPath(slug, `/sites/${siteId}`), label: `${theme.site.name}: Pages` }}>
        {theme.hasUnpublished ? "Saved changes not yet published." : theme.publishedVersion ? `Version ${theme.publishedVersion} is live.` : "The default Theme is live."}
      </PageHeader>

      {notice ? <Notice className="mb-6">{NOTICES[notice]}</Notice> : null}
      <FormError message={cssError ?? error} className="mb-6" />

      <div className="mb-8 flex flex-wrap items-center gap-3">
        <form method="post" action={`${base}/publish`}>
          <input type="hidden" name="version" value={theme.versions[0]?.number ?? ""} />
          <Button type="submit" disabled={!theme.hasUnpublished}>
            Publish Theme
          </Button>
        </form>
        <form method="post" action={`${base}/preview`} target="_blank">
          <Button type="submit" variant="outline">
            Preview home Page<span className="sr-only"> (opens in a new tab)</span>
          </Button>
        </form>
        <p className="text-sm text-muted-foreground">Save first: previews show the newest saved version, with any unpublished Page changes.</p>
      </div>

      <form method="post" action={`${base}/save`} className="grid gap-6">
        <SectionCard title="Colours">
          <div className="grid gap-4 sm:grid-cols-2">
            {COLOURS.map((colour) => (
              <ColourField key={colour.name} {...colour} value={values[colour.name]} error={errorOn(colour.name)} />
            ))}
          </div>
        </SectionCard>

        <SectionCard title="Fonts">
          <p className="text-sm text-muted-foreground">
            Google Fonts, served without tracking visitors. Uploading your own fonts comes with the media library.
          </p>
          <div className="grid gap-4 sm:grid-cols-2">
            <SelectField id="theme-headingFont" name="headingFont" label="Headings" options={FONT_OPTIONS} defaultValue={values.headingFont} error={errorOn("headingFont")} />
            <SelectField id="theme-bodyFont" name="bodyFont" label="Body text" options={FONT_OPTIONS} defaultValue={values.bodyFont} error={errorOn("bodyFont")} />
          </div>
        </SectionCard>

        <SectionCard title="Spacing and shape">
          <div className="grid gap-4 sm:grid-cols-3">
            <Field
              id="theme-spacing"
              label="Spacing step (px)"
              name="spacing"
              type="number"
              min={2}
              max={16}
              required
              defaultValue={values.spacing}
              hint="2 to 16. Larger gaps are multiples of it."
              error={errorOn("spacing")}
            />
            <Field
              id="theme-radius"
              label="Corner radius (px)"
              name="radius"
              type="number"
              min={0}
              max={32}
              required
              defaultValue={values.radius}
              hint="0 for square corners, up to 32."
              error={errorOn("radius")}
            />
            <SelectField
              id="theme-buttonStyle"
              name="buttonStyle"
              label="Buttons"
              options={BUTTON_STYLES}
              defaultValue={values.buttonStyle}
              error={errorOn("buttonStyle")}
            />
          </div>
        </SectionCard>

        <Button type="submit" className="justify-self-start">
          Save Theme
        </Button>
      </form>

      <section id="custom-css" aria-labelledby="custom-css-heading" className="mt-10 grid gap-4 rounded-xl border bg-card p-6 shadow-sm">
        <h2 id="custom-css-heading" className="text-lg font-semibold">
          Custom CSS
        </h2>
        <p className="text-sm text-muted-foreground">
          Your own CSS for this Site only. It wins over the Theme above and the Components&apos; own styles. Saving makes a new version;
          preview it, then publish the Theme.
        </p>
        <form method="post" action={`${base}/css`} className="grid gap-4">
          <div className="grid gap-2">
            <Label htmlFor="theme-customCss">CSS</Label>
            {theme.failedCssAttempt !== null ? (
              <p id="theme-customCss-attempt" className="text-sm text-muted-foreground">
                Showing your last attempt, which was not saved. The saved CSS is unchanged until you fix and save it.
              </p>
            ) : null}
            <Textarea
              id="theme-customCss"
              name="customCss"
              rows={14}
              maxLength={CUSTOM_CSS_MAX_LENGTH}
              spellCheck={false}
              className="font-mono text-sm"
              defaultValue={theme.failedCssAttempt ?? theme.customCss}
              aria-describedby={[
                theme.failedCssAttempt !== null ? "theme-customCss-attempt" : "",
                "theme-customCss-hint",
                cssError ? "theme-customCss-error" : "",
              ]
                .filter(Boolean)
                .join(" ")}
              aria-invalid={cssError ? true : undefined}
              autoFocus={!!cssError}
            />
            <p id="theme-customCss-hint" className="text-sm text-muted-foreground">
              Target the class names below, and the Theme&apos;s colours and sizes as var(--bc-color-primary) and so on.
            </p>
            {cssError ? (
              <p id="theme-customCss-error" className="text-sm font-medium text-destructive">
                {cssError}
              </p>
            ) : null}
          </div>
          <Button type="submit" variant="secondary" className="justify-self-start">
            Save CSS
          </Button>
        </form>
        <details className="text-sm">
          <summary className="cursor-pointer font-medium">Class names you can target</summary>
          <Table className="mt-2">
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Selector</TableHead>
                <TableHead scope="col">Styles</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              <TableRow>
                <TableCell>
                  <code>.bc-button</code>
                </TableCell>
                <TableCell>Any button or button-style link</TableCell>
              </TableRow>
              {componentRegistry.all().flatMap((definition) =>
                definition.classNames.map((entry) => (
                  <TableRow key={entry.selector}>
                    <TableCell>
                      <code>{entry.selector}</code>
                    </TableCell>
                    <TableCell>{`${definition.name}: ${entry.description}`}</TableCell>
                  </TableRow>
                )),
              )}
            </TableBody>
          </Table>
        </details>
      </section>

      <SectionCard title="Versions" className="mt-10">
        {theme.versions.length === 0 ? (
          <p className="text-sm text-muted-foreground">No saved versions yet. The Site uses the default Theme.</p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Version</TableHead>
                <TableHead scope="col">Saved</TableHead>
                <TableHead scope="col">By</TableHead>
                <TableHead scope="col">
                  <span className="sr-only">Actions</span>
                </TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {theme.versions.map((version, index) => (
                <TableRow key={version.number}>
                  <TableCell className="font-medium">
                    {`Version ${version.number} `}
                    {version.isPublished ? <Badge variant="secondary">Live</Badge> : null}
                  </TableCell>
                  <TableCell>{version.createdAt.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" })}</TableCell>
                  <TableCell>{version.createdBy ?? "Former Staff"}</TableCell>
                  <TableCell>
                    {index > 0 ? (
                      <form method="post" action={`${base}/versions/${version.number}/restore`}>
                        <Button type="submit" variant="outline" size="sm">
                          Restore<span className="sr-only">{` version ${version.number}`}</span>
                        </Button>
                      </form>
                    ) : null}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </SectionCard>
    </>
  );
}

function ColourField({ name, label, hint, value, error }: { name: TokenName; label: string; hint: string; value: string; error: string | null }) {
  const id = `theme-${name}`;
  return (
    <div className="grid gap-2">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-3">
        <input
          type="color"
          id={id}
          name={name}
          defaultValue={value}
          aria-describedby={[`${id}-hint`, error ? `${id}-error` : ""].filter(Boolean).join(" ")}
          aria-invalid={error ? true : undefined}
          autoFocus={!!error}
          className="h-10 w-14 cursor-pointer rounded-md border border-input bg-transparent p-1"
        />
      </div>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {hint}
      </p>
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  );
}
