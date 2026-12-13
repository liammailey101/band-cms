import type { Metadata } from "next";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { Field, FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { ListPager } from "@/admin/components/list-pager";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SelectField } from "@/admin/components/select-field";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { componentRegistry } from "@/components/registry";
import { getDb } from "@/db/client";
import { PAGE_HOOK_SELECTORS } from "@/sites/page-hooks";
import { CUSTOM_CSS_MAX_LENGTH } from "@/themes/custom-css";
import { FONT_LIBRARY } from "@/themes/fonts";
import { SAVED_THEME_NAME_MAX, savedThemesFor } from "@/themes/saved-themes";
import { themeForDesign } from "@/themes/themes";
import { tokensToForm, type TokenName } from "@/themes/tokens";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<Partial<Record<"error" | "field" | "detail" | "page" | keyof typeof NOTICES, string>>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Theme", await searchParams) };
}

const NOTICES = {
  saved: "Saved as a new Theme version. Preview it, then publish to show it to visitors.",
  unchanged: "Nothing had changed, so no new version was saved.",
  published: "Theme published. Visitors now see it.",
  restored: "Earlier version restored as the newest. Publish to show it to visitors.",
  "saved-theme-saved": "Saved to the Workspace. Other Sites' Themes can now start from it.",
  "saved-theme-replaced": "Saved theme updated. Sites that already used it keep their own Theme.",
  "saved-theme-applied": "Saved theme copied in as a new Theme version. Preview it, then publish to show it to visitors.",
  "saved-theme-deleted": "Saved theme deleted. Sites that used it keep their own Theme.",
} as const;

const FONT_OPTIONS = FONT_LIBRARY.map((font) => ({ value: font.id, label: font.family }));
const BUTTON_STYLES = [
  { value: "solid", label: "Solid (main colour fill)" },
  { value: "outline", label: "Outline (main colour border and text)" },
];
const HEADING_CASES = [
  { value: "as-typed", label: "As typed" },
  { value: "uppercase", label: "All capitals" },
];
const HEADING_WEIGHTS = [
  { value: "bold", label: "Bold" },
  { value: "regular", label: "Regular (for heavy fonts such as Anton)" },
];

const COLOURS: { name: TokenName; label: string; hint: string }[] = [
  { name: "background", label: "Page background", hint: "Behind everything." },
  { name: "contentBackground", label: "Content background", hint: "Behind each Page's own content, between the header and footer. Often the same as the page background." },
  { name: "surface", label: "Panel background", hint: "Cards and boxed areas." },
  { name: "text", label: "Text", hint: "Must be readable on every background." },
  { name: "headingText", label: "Headings", hint: "Often the same as Text, or a little brighter. Must be readable on every background." },
  { name: "mutedText", label: "Quiet text", hint: "Dates and captions. Must be readable on every background." },
  { name: "primary", label: "Main colour", hint: "Buttons and highlights." },
  { name: "onPrimary", label: "Text on main colour", hint: "Button labels." },
  { name: "link", label: "Links", hint: "Also used for focus outlines. Must be readable on every background." },
];

/**
 * A Site's Theme: its design tokens, saved as versions. Saved changes show
 * only in previews until published. Designers of the Site's Artist and owners only.
 */
export default async function ThemeScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const theme = await themeForDesign(db, staff, siteId).catch(notFoundOnRefusal);
  const saved = await savedThemesFor(db, staff, siteId, await pageRequestFor(db, staff.id, "saved-themes", query));
  const values = tokensToForm(theme.tokens);
  const lineNote = query.detail && /^\d+$/.test(query.detail) ? ` The problem is near line ${query.detail}.` : "";
  // Fields are theme-<name>, but for the Saved theme name; custom CSS problems say which line.
  const problems = problemsFromQuery(query).map((p) =>
    p.field === "customCss" ? { ...p, message: `${p.message}${lineNote}` } : p.field === "name" ? { ...p, id: "saved-theme-name" } : p,
  );
  const errorOn = (name: TokenName) => problems.find((p) => p.field === name)?.message ?? null;
  const cssError = problems.find((p) => p.field === "customCss")?.message ?? null;
  const notice = (Object.keys(NOTICES) as (keyof typeof NOTICES)[]).find((key) => query[key]);
  const base = adminPath(slug, `/sites/${siteId}/theme`);

  return (
    <>
      <PageHeader title={`${theme.site.name}: Theme`} back={{ href: adminPath(slug, `/sites/${siteId}`), label: `${theme.site.name}: Pages` }}>
        {theme.hasUnpublished ? "Saved changes not yet published." : theme.publishedVersion ? `Version ${theme.publishedVersion} is live.` : "The default Theme is live."}
      </PageHeader>
      <FormChecks idPrefix="theme" problems={problems}>

        {notice ? <Notice className="mb-6">{NOTICES[notice]}</Notice> : null}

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

        <form method="post" action={`${base}/save`} noValidate className="grid gap-6">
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
              <SelectField id="theme-headingFont" name="headingFont" label="Headings" options={FONT_OPTIONS} defaultValue={values.headingFont} error={errorOn("headingFont")} summarised />
              <SelectField id="theme-bodyFont" name="bodyFont" label="Body text" options={FONT_OPTIONS} defaultValue={values.bodyFont} error={errorOn("bodyFont")} summarised />
              <SelectField
                id="theme-headingCase"
                name="headingCase"
                label="Heading letters"
                options={HEADING_CASES}
                defaultValue={values.headingCase}
                error={errorOn("headingCase")}
                summarised
              />
              <SelectField
                id="theme-headingWeight"
                name="headingWeight"
                label="Heading weight"
                options={HEADING_WEIGHTS}
                defaultValue={values.headingWeight}
                error={errorOn("headingWeight")}
                summarised
              />
            </div>
          </SectionCard>

          <SectionCard title="Spacing and shape">
            <div className="grid gap-4 sm:grid-cols-2">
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
                summarised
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
                summarised
              />
              <SelectField
                id="theme-buttonStyle"
                name="buttonStyle"
                label="Buttons"
                options={BUTTON_STYLES}
                defaultValue={values.buttonStyle}
                error={errorOn("buttonStyle")}
                summarised
              />
              <Field
                id="theme-contentWidth"
                label="Content width (px)"
                name="contentWidth"
                type="number"
                min={640}
                max={1600}
                required
                defaultValue={values.contentWidth}
                hint="640 to 1600. The widest the Site's content grows."
                error={errorOn("contentWidth")}
                summarised
              />
            </div>
          </SectionCard>

          <Button type="submit" className="justify-self-start">
            Save Theme
          </Button>
        </form>

        <section id="custom-css" aria-labelledby="custom-css-heading" className="mt-10 grid gap-4 rounded-lg border bg-card p-4">
          <h2 id="custom-css-heading" className="text-lg font-semibold">
            Custom CSS
          </h2>
          <p className="text-sm text-muted-foreground">
            Your own CSS for this Site only. It wins over the Theme above and the Components&apos; own styles. Saving makes a new version;
            preview it, then publish the Theme.
          </p>
          <form method="post" action={`${base}/css`} noValidate className="grid gap-4">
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
              />
              <p id="theme-customCss-hint" className="text-sm text-muted-foreground">
                Target the class names below, and the Theme&apos;s colours and sizes as var(--bc-color-primary) and so on. To style one Page or
                section, start a selector with its hook, listed first below.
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
            <summary className="cursor-pointer font-medium">Page hooks and class names you can target</summary>
            <Table className="mt-2">
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Selector</TableHead>
                  <TableHead scope="col">Styles</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {PAGE_HOOK_SELECTORS.map((hook) => (
                  <TableRow key={hook.selector}>
                    <TableCell>
                      <code>{hook.selector}</code>
                    </TableCell>
                    <TableCell>{`${hook.description}. Set Theme colours and fonts here, such as --bc-color-primary, to change them on those Pages, header and footer included (the page background: body:has(…)).`}</TableCell>
                  </TableRow>
                ))}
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

        <section id="saved-themes" aria-labelledby="saved-themes-heading" className="mt-10 grid gap-4 rounded-lg border bg-card p-4">
          <h2 id="saved-themes-heading" className="text-lg font-semibold">
            Saved themes
          </h2>
          <p className="text-sm text-muted-foreground">
            Keep this Theme in the Workspace to start other Sites from it. Starting from one copies it, so changing a Saved theme later never changes a Site.
          </p>
          {saved.total > 0 ? (
            <div>
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Name</TableHead>
                    <TableHead scope="col">Saved from</TableHead>
                    <TableHead scope="col">By</TableHead>
                    <TableHead scope="col">Last saved</TableHead>
                    <TableHead scope="col">
                      <span className="sr-only">Actions</span>
                    </TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {saved.items.map((item) => (
                    <TableRow key={item.id}>
                      <TableCell className="font-medium">{item.name}</TableCell>
                      <TableCell>{item.savedFrom ?? "A deleted Site"}</TableCell>
                      <TableCell>{item.savedBy ?? "Former Staff"}</TableCell>
                      <TableCell>{item.updatedAt.toLocaleString("en-GB", { dateStyle: "medium", timeStyle: "short", timeZone: "Europe/London" })}</TableCell>
                      <TableCell>
                        <div className="flex flex-wrap items-start gap-2">
                          <form method="post" action={`${base}/saved/${item.id}/apply`}>
                            <Button type="submit" variant="outline" size="sm">
                              Start from this<span className="sr-only">{`: ${item.name}`}</span>
                            </Button>
                          </form>
                          {item.canChange ? (
                            <details>
                              <summary className="cursor-pointer rounded-md px-2 py-1 text-sm text-destructive">
                                Delete…<span className="sr-only">{` ${item.name}`}</span>
                              </summary>
                              <form method="post" action={`${base}/saved/${item.id}/delete`} className="mt-2">
                                <Button type="submit" variant="destructive" size="sm">
                                  {`Delete ${item.name} for good`}
                                </Button>
                              </form>
                            </details>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <ListPager workspace={slug} path={`/sites/${siteId}/theme`} anchor="saved-themes" list="saved-themes" paged={saved} noun={["Saved theme", "Saved themes"]} className="mt-3" />
            </div>
          ) : (
            <p className="text-sm text-muted-foreground">The Workspace has no Saved themes yet.</p>
          )}
          <form method="post" action={`${base}/saved`} noValidate className="grid max-w-xl gap-4">
            <Field
              id="saved-theme-name"
              label="Save this Theme as"
              name="name"
              required
              maxLength={SAVED_THEME_NAME_MAX}
              hint="A name for the Workspace, such as Dark stage. Saves the Theme as last saved here, published or not."
              error={problems.find((p) => p.field === "name")?.message ?? null}
              summarised
            />
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" name="replace" className="size-4 accent-primary" />
              Replace a Saved theme with the same name
            </label>
            <Button type="submit" variant="secondary" className="justify-self-start">
              Save to Workspace
            </Button>
          </form>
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
      </FormChecks>
    </>
  );
}

function ColourField({ name, label, hint, value, error }: { name: TokenName; label: string; hint: string; value: string; error: string | null }) {
  const id = `theme-${name}`;
  return (
    <div data-invalid={error ? "" : undefined} className={FIELD_GROUP}>
      <Label htmlFor={id}>{label}</Label>
      <p id={`${id}-hint`} className="text-sm text-muted-foreground">
        {hint}
      </p>
      {error ? (
        <p id={`${id}-error`} className="text-sm font-medium text-destructive">
          {error}
        </p>
      ) : null}
      <div className="flex items-center gap-3">
        <input
          type="color"
          id={id}
          name={name}
          defaultValue={value}
          aria-describedby={[error ? `${id}-error` : "", `${id}-hint`].filter(Boolean).join(" ")}
          aria-invalid={error ? true : undefined}
          className="h-10 w-14 cursor-pointer rounded-md border border-input bg-transparent p-1"
        />
      </div>
    </div>
  );
}
