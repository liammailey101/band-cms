import type { Metadata } from "next";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { componentRegistry } from "@/components/registry";
import { getDb } from "@/db/client";
import { PAGE_HOOK_SELECTORS } from "@/sites/page-hooks";
import { CUSTOM_CSS_MAX_LENGTH } from "@/themes/custom-css";
import { themeForDesign } from "@/themes/themes";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<Partial<Record<"error" | "field" | "detail", string>>>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Edit the CSS", await searchParams) };
}

/**
 * The Look screen's Advanced page (#298): the Site's CSS by hand, for small
 * fixes to what the AI site creator wrote (ADR 0011). Saving makes a new
 * version; publishing it waits for the accessibility check.
 */
export default async function EditCssScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const theme = await themeForDesign(getDb(), staff, siteId).catch(notFoundOnRefusal);
  const lineNote = query.detail && /^\d+$/.test(query.detail) ? ` The problem is near line ${query.detail}.` : "";
  const problems = problemsFromQuery(query).map((p) => (p.field === "customCss" ? { ...p, message: `${p.message}${lineNote}` } : p));
  const cssError = problems.find((p) => p.field === "customCss")?.message ?? null;
  const base = adminPath(slug, `/sites/${siteId}/look`);

  return (
    <>
      <PageHeader title={`${theme.site.name}: Edit the CSS`} back={{ href: base, label: `${theme.site.name}: Look` }}>
        The Site&apos;s look is CSS. It wins over the Components&apos; own styles. Saving makes a new version; the accessibility check must pass before it is published.
      </PageHeader>
      <FormChecks idPrefix="look" problems={problems}>
        <section id="custom-css" aria-label="CSS" className="grid gap-4">
          <form method="post" action={`${base}/css/save`} noValidate className="grid gap-4">
            <div className="grid gap-2">
              <Label htmlFor="look-customCss">CSS</Label>
              {theme.failedCssAttempt !== null ? (
                <p id="look-customCss-attempt" className="text-sm text-muted-foreground">
                  Showing your last attempt, which was not saved. The saved CSS is unchanged until you fix and save it.
                </p>
              ) : null}
              <Textarea
                id="look-customCss"
                name="customCss"
                rows={14}
                maxLength={CUSTOM_CSS_MAX_LENGTH}
                spellCheck={false}
                className="font-mono text-sm"
                defaultValue={theme.failedCssAttempt ?? theme.customCss}
                aria-describedby={[
                  theme.failedCssAttempt !== null ? "look-customCss-attempt" : "",
                  "look-customCss-hint",
                  cssError ? "look-customCss-error" : "",
                ]
                  .filter(Boolean)
                  .join(" ")}
                aria-invalid={cssError ? true : undefined}
              />
              <p id="look-customCss-hint" className="text-sm text-muted-foreground">
                Target the class names below, and set colours and sizes as variables such as var(--bc-color-primary) in :root. To style one Page or
                section, start a selector with its hook, listed first below.
              </p>
              {cssError ? (
                <p id="look-customCss-error" className="text-sm font-medium text-destructive">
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
                    <TableCell>{`${hook.description}. Set colour and font variables here, such as --bc-color-primary, to change them on those Pages, header and footer included (the page background: body:has(…)).`}</TableCell>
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
      </FormChecks>
    </>
  );
}
