import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { findEnquiry } from "@/forms/enquiries";

type Props = { params: Promise<{ workspace: string; artist: string; enquiry: string }> };

export const metadata: Metadata = { title: "Delete enquiry" };

/** Confirm before an enquiry is deleted for good. */
export default async function DeleteEnquiryScreen({ params }: Props) {
  const { workspace: slug, artist: artistId, enquiry: enquiryId } = await params;
  const { staff } = await requireStaff(slug);
  const enquiry = await findEnquiry(getDb(), staff, artistId, enquiryId).catch(notFoundOnRefusal);
  const enquiryPath = adminPath(slug, `/artists/${enquiry.artistId}/enquiries/${enquiry.id}`);

  return (
    <>
      <PageHeader title={`Delete the enquiry from ${enquiry.replyTo}?`} back={{ href: enquiryPath, label: "Enquiry" }}>
        It is removed from the admin for good. Copies already emailed are not affected.
      </PageHeader>
      <form method="post" action={`${enquiryPath}/delete/confirm`} className="flex items-center gap-3">
        <Button type="submit" variant="destructive">
          Delete enquiry
        </Button>
        <Button asChild variant="outline">
          <Link href={enquiryPath}>Cancel</Link>
        </Button>
      </form>
    </>
  );
}
