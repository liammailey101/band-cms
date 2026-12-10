import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { editableRelease } from "@/content/releases";
import { getDb } from "@/db/client";

type Props = { params: Promise<{ workspace: string; artist: string; item: string }> };

export const metadata: Metadata = { title: "Delete Release" };

/** Confirm before a Release is deleted from every Site for good. */
export default async function DeleteReleaseScreen({ params }: Props) {
  const { workspace: slug, artist: artistId, item: releaseId } = await params;
  const { staff } = await requireStaff(slug);
  const release = await editableRelease(getDb(), staff, artistId, releaseId).catch(notFoundOnRefusal);
  const releasePath = adminPath(slug, `/artists/${release.artistId}/releases/${release.id}`);
  const name = release.draft.title;

  return (
    <>
      <PageHeader title={`Delete ${name}?`} back={{ href: releasePath, label: name }}>
        {release.status !== "draft"
          ? "This takes it off every Site and deletes it for good, tracklist and all. It cannot be undone. To take it down but keep it, unpublish it instead."
          : "This deletes it for good. It cannot be undone."}
      </PageHeader>
      <form method="post" action={`${releasePath}/delete/confirm`} className="flex items-center gap-3">
        <Button type="submit" variant="destructive">
          Delete Release
        </Button>
        <Button asChild variant="outline">
          <Link href={releasePath}>Cancel</Link>
        </Button>
      </form>
    </>
  );
}
