import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { FormError } from "@/admin/components/form-error";
import { ImportRowProblems } from "@/admin/components/import-row-problems";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { CONTENT_TYPES } from "@/admin/content-types";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { checkImport } from "@/imports/content-imports";

type Props = {
  params: Promise<{ workspace: string; artist: string; import: string }>;
  searchParams: Promise<{ error?: string }>;
};

export const metadata: Metadata = { title: "Import: check rows" };

/** Step 3 of a spreadsheet import: every row checked, the ones that would fail listed with why, then import. */
export default async function ImportCheckScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, import: importId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const { import: found, ready, failed, failing, sample } = await checkImport(getDb(), staff, artistId, importId).catch(notFoundOnRefusal);
  const base = adminPath(slug, `/artists/${found.artistId}/import/${found.id}`);
  if (found.status !== "ready") redirect(base);
  const type = CONTENT_TYPES[found.contentType];
  const shownFields = found.fields.filter((field) => found.columns[field.key] !== undefined);

  return (
    <>
      <PageHeader title={`Import ${type.items}: check rows`} back={{ href: base, label: "Match columns" }}>
        {`${ready} of ${found.rows.length} rows are ready to import${found.publish ? " and publish" : " as Drafts"}.${failed > 0 ? ` ${failed} would be left out.` : ""}`}
      </PageHeader>
      <FormError message={workspaceErrorMessage(query.error)} className="mb-6" />
      <div className="grid gap-6">
        <ImportRowProblems title={`Rows that would be left out (${failed})`} problems={failing}>
          <p className="text-sm text-muted-foreground">
            Fix these in the file and upload it again, or import the rest now and add these by hand. Rows are numbered as in the spreadsheet.
          </p>
          {failed > failing.length ? <p className="text-sm text-muted-foreground">{`Only the first ${failing.length} are listed.`}</p> : null}
        </ImportRowProblems>
        {found.publish ? (
          <p className="text-sm text-muted-foreground">Items whose images have no alt text yet are added as Drafts, to publish once the images are described.</p>
        ) : null}
        <SectionCard title="The first rows, as they will be read">
          <div className="overflow-x-auto">
            <Table>
              <TableCaption className="sr-only">The first rows of the file, by field</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">Row</TableHead>
                  {shownFields.map((field) => (
                    <TableHead key={field.key} scope="col">
                      {field.label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {sample.map((row) => (
                  <TableRow key={row.row}>
                    <TableCell className="tabular-nums">{row.row}</TableCell>
                    {shownFields.map((field) => (
                      <TableCell key={field.key} className="max-w-64 whitespace-pre-wrap break-words align-top">
                        {row.values[field.key]}
                      </TableCell>
                    ))}
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          </div>
        </SectionCard>
        <div className="flex flex-wrap items-center gap-3">
          {ready > 0 ? (
            <form method="post" action={`${base}/run`}>
              <Button type="submit">{`Import ${ready} ${ready === 1 ? type.item : type.items}`}</Button>
            </form>
          ) : null}
          <Button asChild variant="outline">
            <Link href={base}>Change the columns</Link>
          </Button>
        </div>
      </div>
    </>
  );
}
