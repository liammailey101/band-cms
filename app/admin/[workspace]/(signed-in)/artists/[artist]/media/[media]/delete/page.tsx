import type { Metadata } from "next";
import Link from "next/link";
import { MediaUsageList } from "@/admin/components/media-usage-list";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { mediaWithUsage } from "@/media/media";

type Props = { params: Promise<{ workspace: string; artist: string; media: string }> };

export const metadata: Metadata = { title: "Delete media" };

/** Confirm before a media item is deleted for good, saying which Pages will stop showing it. */
export default async function DeleteMediaScreen({ params }: Props) {
  const { workspace: slug, artist: artistId, media: mediaId } = await params;
  const { staff } = await requireStaff(slug);
  const { item, usage, content } = await mediaWithUsage(getDb(), staff, artistId, mediaId).catch(notFoundOnRefusal);
  const itemPath = adminPath(slug, `/artists/${item.artistId}/media/${item.id}`);

  return (
    <>
      <PageHeader title={`Delete ${item.title}?`} back={{ href: itemPath, label: item.title }}>
        This deletes it and its files for good. It cannot be undone.
      </PageHeader>
      <div className="mb-6 grid gap-2">
        <MediaUsageList slug={slug} artistId={item.artistId} usage={usage} content={content} lead="These use it, and will stop showing it:" />
      </div>
      <form method="post" action={`${itemPath}/delete/confirm`} className="flex items-center gap-3">
        <Button type="submit" variant="destructive">{`Delete ${item.title}`}</Button>
        <Button asChild variant="outline">
          <Link href={itemPath}>Cancel</Link>
        </Button>
      </form>
    </>
  );
}
