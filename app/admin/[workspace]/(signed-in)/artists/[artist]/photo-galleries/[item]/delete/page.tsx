import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { editablePhotoGallery } from "@/content/photo-galleries";
import { getDb } from "@/db/client";

type Props = { params: Promise<{ workspace: string; artist: string; item: string }> };

export const metadata: Metadata = { title: "Delete Photo gallery" };

/** Confirm before a Photo gallery is deleted from every Site for good. */
export default async function DeletePhotoGalleryScreen({ params }: Props) {
  const { workspace: slug, artist: artistId, item: galleryId } = await params;
  const { staff } = await requireStaff(slug);
  const gallery = await editablePhotoGallery(getDb(), staff, artistId, galleryId).catch(notFoundOnRefusal);
  const galleryPath = adminPath(slug, `/artists/${gallery.artistId}/photo-galleries/${gallery.id}`);
  const name = gallery.draft.title;

  return (
    <>
      <PageHeader title={`Delete ${name}?`} back={{ href: galleryPath, label: name }}>
        {gallery.status !== "draft"
          ? "This takes it off every Site and deletes it for good, but its photos stay in the media library. It cannot be undone. To take it down but keep it, unpublish it instead."
          : "This deletes it for good. It cannot be undone."}
      </PageHeader>
      <form method="post" action={`${galleryPath}/delete/confirm`} className="flex items-center gap-3">
        <Button type="submit" variant="destructive">
          Delete Photo gallery
        </Button>
        <Button asChild variant="outline">
          <Link href={galleryPath}>Cancel</Link>
        </Button>
      </form>
    </>
  );
}
