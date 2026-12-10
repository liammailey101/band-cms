import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { editableGig, gigName } from "@/content/gigs";
import { getDb } from "@/db/client";

type Props = { params: Promise<{ workspace: string; artist: string; item: string }> };

export const metadata: Metadata = { title: "Delete Gig" };

/** Confirm before a Gig is deleted from every Site for good. */
export default async function DeleteGigScreen({ params }: Props) {
  const { workspace: slug, artist: artistId, item: gigId } = await params;
  const { staff } = await requireStaff(slug);
  const gig = await editableGig(getDb(), staff, artistId, gigId).catch(notFoundOnRefusal);
  const gigPath = adminPath(slug, `/artists/${gig.artistId}/gigs/${gig.id}`);
  const name = gigName(gig.draft);

  return (
    <>
      <PageHeader title={`Delete ${name}?`} back={{ href: gigPath, label: name }}>
        {gig.status !== "draft"
          ? "This takes it off every Site and deletes it for good, set list and all. It cannot be undone. To take it down but keep it, unpublish it instead."
          : "This deletes it for good. It cannot be undone."}
      </PageHeader>
      <form method="post" action={`${gigPath}/delete/confirm`} className="flex items-center gap-3">
        <Button type="submit" variant="destructive">
          Delete Gig
        </Button>
        <Button asChild variant="outline">
          <Link href={gigPath}>Cancel</Link>
        </Button>
      </form>
    </>
  );
}
