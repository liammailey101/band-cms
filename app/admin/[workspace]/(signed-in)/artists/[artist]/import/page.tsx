import type { Metadata } from "next";
import Link from "next/link";
import { Field } from "@/admin/components/field";
import { FormChecks } from "@/admin/components/form-checks";
import { ListPager } from "@/admin/components/list-pager";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SelectField } from "@/admin/components/select-field";
import { CONTENT_TYPES } from "@/admin/content-types";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { contentArtist } from "@/content/content-artist";
import { formatSiteDateTime } from "@/content/dates";
import { getDb } from "@/db/client";
import { listImports } from "@/imports/content-imports";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; type?: string; page?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Import from a spreadsheet", await searchParams) };
}

const STATUS = { ready: "Not imported yet", running: "Importing", done: "Imported" } as const;

/** Step 1 of a spreadsheet import: choose what the file holds and upload it. */
export default async function ImportScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const problems = problemsFromQuery(query);
  const errorOn = (name: string) => problems.find((p) => p.field === name)?.message ?? null;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await contentArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const imports = await listImports(db, staff, artist.id, await pageRequestFor(db, staff.id, "imports", query));
  const base = adminPath(slug, `/artists/${artist.id}/import`);

  return (
    <>
      <PageHeader title={`${artist.name}: Import from a spreadsheet`} back={{ href: adminPath(slug), label: "Artists" }}>
        Add many items at once, such as a whole gig archive, from a CSV or Excel file. You match its columns and check every row before anything is added.
      </PageHeader>
      <FormChecks idPrefix="import" problems={problems}>
        <div className="grid gap-6">
          <SectionCard title="Upload a file">
            <form method="post" action={`${base}/upload`} encType="multipart/form-data" noValidate className="grid max-w-md gap-4">
              <SelectField
                id="import-contentType"
                name="contentType"
                label="What the file holds"
                options={Object.entries(CONTENT_TYPES).map(([value, type]) => ({ value, label: type.items }))}
                defaultValue={query.type}
                error={errorOn("contentType")}
                summarised
              />
              <Field
                id="import-file"
                name="file"
                type="file"
                accept=".csv,.tsv,.txt,.xlsx,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
                label="File"
                required
                hint="CSV or Excel (.xlsx), up to 10 MB and 5,000 rows. The first row names the columns; only the first sheet is read. Images are named by their file name in the media library, so upload them there first."
                error={errorOn("file")}
                summarised
              />
              <Button type="submit" className="justify-self-start">
                Upload and match columns
              </Button>
            </form>
          </SectionCard>
          {imports.total > 0 ? (
            <SectionCard title="Recent imports">
              <ul className="grid gap-2 text-sm">
                {imports.items.map((item) => (
                  <li key={item.id}>
                    <Link href={`${base}/${item.id}`} className="underline underline-offset-4">
                      {item.fileName}
                    </Link>{" "}
                    ({CONTENT_TYPES[item.contentType].items}, {STATUS[item.status]}, {formatSiteDateTime(item.createdAt)})
                  </li>
                ))}
              </ul>
              <ListPager workspace={slug} path={`/artists/${artist.id}/import`} list="imports" paged={imports} noun={["import", "imports"]} className="mt-0" />
              <p className="text-sm text-muted-foreground">Uploaded files are kept for a week, then deleted.</p>
            </SectionCard>
          ) : null}
        </div>
      </FormChecks>
    </>
  );
}
