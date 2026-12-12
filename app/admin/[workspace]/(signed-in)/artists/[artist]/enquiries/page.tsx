import type { Metadata } from "next";
import Link from "next/link";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { ListPager } from "@/admin/components/list-pager";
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
  searchParams: Promise<{ deleted?: string; error?: string; page?: string }>;
};

export const metadata: Metadata = { title: "Enquiries" };

/** What visitors sent with the Artist's Enquiry forms, newest first. For owners and Editors. */
export default async function EnquiriesScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const { artist, enquiries } = await listEnquiries(getDb(), staff, artistId, await pageRequestFor(getDb(), staff.id, "enquiries", query)).catch(notFoundOnRefusal);
  const base = adminPath(slug, `/artists/${artist.id}/enquiries`);

  return (
    <>
      <PageHeader title={`${artist.name}: Enquiries`} back={{ href: adminPath(slug), label: "Artists" }}>
        What visitors send with the Enquiry forms on {artist.name}&apos;s Sites. Each is also emailed to the address its form names; reply from there, or from here.
      </PageHeader>
      {query.deleted ? <Notice className="mb-6">Enquiry deleted.</Notice> : null}
      <FormError message={workspaceErrorMessage(query.error)} className="mb-6" />
      {enquiries.total === 0 ? (
        <p className="text-sm text-muted-foreground">No enquiries yet. Add an Enquiry form Component to a Page to take them.</p>
      ) : (
        <>
          <Table>
            <TableCaption className="sr-only">Enquiries to {artist.name}, newest first</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Received (UK time)</TableHead>
                <TableHead scope="col">From</TableHead>
                <TableHead scope="col">Form</TableHead>
                <TableHead scope="col">Site</TableHead>
                <TableHead scope="col">Email</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {enquiries.items.map((enquiry) => (
                <TableRow key={enquiry.id}>
                  <TableCell className="whitespace-nowrap">
                    <Link href={`${base}/${enquiry.id}`} className="underline underline-offset-4">
                      {formatSiteDateTime(enquiry.createdAt)}
                    </Link>
                  </TableCell>
                  <TableCell className="font-medium">{enquiry.replyTo}</TableCell>
                  <TableCell>{enquiry.formName}</TableCell>
                  <TableCell>{enquiry.siteName}</TableCell>
                  <TableCell>{EMAIL_STATUS_WORDS[enquiry.emailStatus]}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ListPager workspace={slug} path={`/artists/${artist.id}/enquiries`} list="enquiries" paged={enquiries} noun={["enquiry", "enquiries"]} />
        </>
      )}
    </>
  );
}
