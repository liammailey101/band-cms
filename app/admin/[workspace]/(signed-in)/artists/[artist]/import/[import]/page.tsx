import type { Metadata } from "next";
import Link from "next/link";
import { FIELD_GROUP } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { FormError } from "@/admin/components/form-error";
import { ImportRowProblems } from "@/admin/components/import-row-problems";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SelectField } from "@/admin/components/select-field";
import { CONTENT_TYPES } from "@/admin/content-types";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { findImport } from "@/imports/content-imports";

type Props = {
  params: Promise<{ workspace: string; artist: string; import: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Import: match columns", await searchParams) };
}

/** Step 2 of a spreadsheet import, matching columns to fields; once imported, how it went. */
export default async function ImportColumnsScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, import: importId } = await params;
  const query = await searchParams;
  const problems = problemsFromQuery(query);
  const errorOn = (name: string) => problems.find((p) => p.field === name)?.message ?? null;
  const publishError = errorOn("publish");
  const { staff } = await requireStaff(slug);
  const found = await findImport(getDb(), staff, artistId, importId).catch(notFoundOnRefusal);
  const type = CONTENT_TYPES[found.contentType];
  const screens = adminPath(slug, `/artists/${found.artistId}`);
  const base = `${screens}/import/${found.id}`;
  const back = { href: `${screens}/import`, label: "Import from a spreadsheet" };

  if (found.status !== "ready") {
    const result = found.result;
    return (
      <>
        <PageHeader title={`Imported ${found.fileName}`} back={back}>
          {result
            ? `${result.created} of ${result.rows} rows added as ${type.items}${result.published > 0 ? `, ${result.published} published` : ", as Drafts"}.`
            : "This import is still running. Reload this page in a moment."}
        </PageHeader>
        <FormError message={workspaceErrorMessage(query.error)} className="mb-6" />
        {result ? (
          <div className="grid gap-6">
            <ImportRowProblems title="Rows left out" problems={result.failed} />
            <ImportRowProblems title="Added, but kept as Drafts" problems={result.keptAsDraft} />
            <p>
              <Link href={`${screens}/${type.section}`} className="underline underline-offset-4">
                {`Go to ${type.items}`}
              </Link>
            </p>
          </div>
        ) : null}
      </>
    );
  }

  const columnOptions = [{ value: "", label: "Not in the file" }, ...found.headers.map((header, index) => ({ value: String(index), label: header || `Column ${index + 1}` }))];
  return (
    <>
      <PageHeader title={`Import ${type.items}: match columns`} back={back}>
        {`${found.fileName}: ${found.rows.length} rows. Choose the column that fills each field; the best guesses are already chosen.`}
      </PageHeader>
      <FormChecks idPrefix="import" problems={problems}>
        <form method="post" action={`${base}/columns`} noValidate className="grid gap-6">
          <SectionCard title="Columns">
            <div className="grid max-w-2xl gap-4 sm:grid-cols-2">
              {found.fields.map((field) => (
                <SelectField
                  key={field.key}
                  id={`import-column-${field.key}`}
                  name={`column-${field.key}`}
                  label={field.required ? `${field.label} (required)` : field.label}
                  options={columnOptions}
                  defaultValue={found.columns[field.key] === undefined ? "" : String(found.columns[field.key])}
                  hint={field.hint}
                  error={errorOn(`column-${field.key}`)}
                  summarised
                />
              ))}
            </div>
          </SectionCard>
          <SectionCard title="When imported">
            <fieldset
              id="import-publish"
              tabIndex={-1}
              data-invalid={publishError ? "" : undefined}
              aria-describedby={publishError ? "import-publish-error" : undefined}
              className={`${FIELD_GROUP} text-sm`}
            >
              <legend className="sr-only">When imported</legend>
              {publishError ? (
                <p id="import-publish-error" className="font-medium text-destructive">
                  {publishError}
                </p>
              ) : null}
              <label className="flex items-center gap-2">
                <input type="radio" name="publish" value="draft" defaultChecked={!found.publish || !found.mayPublish} className="size-4" />
                Add them as Drafts, to check and publish later
              </label>
              {found.mayPublish ? (
                <label className="flex items-center gap-2">
                  <input type="radio" name="publish" value="publish" defaultChecked={found.publish} className="size-4" />
                  Publish them straight away on every Site of {found.artistName}
                </label>
              ) : null}
            </fieldset>
          </SectionCard>
          <Button type="submit" className="justify-self-start">
            Check the rows
          </Button>
        </form>
      </FormChecks>
    </>
  );
}
