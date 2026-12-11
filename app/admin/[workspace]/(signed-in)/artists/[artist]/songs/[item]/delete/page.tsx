import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { editableSong } from "@/content/songs";
import { getDb } from "@/db/client";

type Props = { params: Promise<{ workspace: string; artist: string; item: string }> };

export const metadata: Metadata = { title: "Delete Song" };

/** Confirm before a Song is deleted from every Site for good. */
export default async function DeleteSongScreen({ params }: Props) {
  const { workspace: slug, artist: artistId, item: songId } = await params;
  const { staff } = await requireStaff(slug);
  const song = await editableSong(getDb(), staff, artistId, songId).catch(notFoundOnRefusal);
  const songPath = adminPath(slug, `/artists/${song.artistId}/songs/${song.id}`);
  const name = song.draft.title;

  return (
    <>
      <PageHeader title={`Delete ${name}?`} back={{ href: songPath, label: name }}>
        {song.status !== "draft"
          ? "This takes it off every Site and deletes it for good. It cannot be undone. To take it down but keep it, unpublish it instead."
          : "This deletes it for good. It cannot be undone."}
      </PageHeader>
      <form method="post" action={`${songPath}/delete/confirm`} className="flex items-center gap-3">
        <Button type="submit" variant="destructive">
          Delete Song
        </Button>
        <Button asChild variant="outline">
          <Link href={songPath}>Cancel</Link>
        </Button>
      </form>
    </>
  );
}
