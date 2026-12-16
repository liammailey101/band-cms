import type { Metadata } from "next";
import Link from "next/link";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { FilterBar } from "@/admin/components/filter-bar";
import { isFiltered, readListFilter } from "@/admin/lists/list-filter";
import { LIST_FILTERS } from "@/admin/lists/list-specs";
import { ListPager } from "@/admin/components/list-pager";
import { EmptyList } from "@/admin/components/empty-list";
import { PageHeader } from "@/admin/components/page-header";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { formatSiteDateTime } from "@/content/dates";
import { getDb } from "@/db/client";
import { listEnquiries } from "@/forms/enquiries";

/** How each enquiry's email went, in words. */
const EMAIL_STATUS_WORDS = { sent: "Sent", failed: "Not sent", "not emailed": "Kept here only" } as const;

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export const metadata: Metadata = { title: "Enquiries" };

/** What visitors sent with the Artist's Enquiry forms, newest first. For owners and Editors. */
export default async function EnquiriesScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const filter = readListFilter(LIST_FILTERS["enquiries"], query);
  const { artist, enquiries } = await listEnquiries(getDb(), staff, artistId, { filter, page: await pageRequestFor(getDb(), staff.id, "enquiries", query) }).catch(notFoundOnRefusal);
  const base = adminPath(slug, `/artists/${artist.id}/enquiries`);

  return (
    <>
      <PageHeader
        title={`${artist.name}: Enquiries`}
      >
        What visitors send with the Enquiry forms on {artist.name}&apos;s Sites. Each is also emailed to the address its form names; reply from there, or from here.
      </PageHeader>
      {query.deleted ? <Notice className="mb-6">Enquiry deleted.</Notice> : null}
      <FormError message={workspaceErrorMessage(query.error)} className="mb-6" />
      {enquiries.total === 0 && !isFiltered(filter) ? (
        <EmptyList
          title="No enquiries yet"
        >
          Add an Enquiry form Component to a Page to take them. Each one visitors send shows here and is emailed to the address its form names.
        </EmptyList>
      ) : (
        <>
          <FilterBar workspace={slug} path={`/artists/${artistId}/enquiries`} id="enquiries" spec={LIST_FILTERS["enquiries"]} filter={filter} total={enquiries.total} noun={["enquiry", "enquiries"]} />
          {enquiries.total === 0 ? (
            <p className="text-sm text-muted-foreground">No enquiries match these filters.</p>
          ) : (
            <>
              <Table data-cards="">
                <TableCaption className="sr-only">Enquiries to {artist.name}, newest first</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">From</TableHead>
                    <TableHead scope="col">Received (UK time)</TableHead>
                    <TableHead scope="col">Form</TableHead>
                    <TableHead scope="col">Site</TableHead>
                    <TableHead scope="col">Email</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {enquiries.items.map((enquiry) => (
                    <TableRow key={enquiry.id}>
                      <TableCell data-card="title" className="font-medium">
                        <Link href={`${base}/${enquiry.id}`} className="underline underline-offset-4 [overflow-wrap:anywhere]">
                          {enquiry.replyTo}
                        </Link>
                      </TableCell>
                      <TableCell data-label="Received" className="whitespace-nowrap">
                        {formatSiteDateTime(enquiry.createdAt)}
                      </TableCell>
                      <TableCell data-label="Form">{enquiry.formName}</TableCell>
                      <TableCell data-label="Site">{enquiry.siteName}</TableCell>
                      <TableCell data-label="Email">{EMAIL_STATUS_WORDS[enquiry.emailStatus]}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <ListPager workspace={slug} path={`/artists/${artist.id}/enquiries`} query={filter} list="enquiries" paged={enquiries} noun={["enquiry", "enquiries"]} />
            </>
          )}
        </>
      )}
    </>
  );
}
