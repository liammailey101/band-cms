import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { editableNewsPost } from "@/content/news";
import { getDb } from "@/db/client";

type Props = { params: Promise<{ workspace: string; artist: string; item: string }> };

export const metadata: Metadata = { title: "Delete News post" };

/** Confirm before a News post is deleted from every Site for good. */
export default async function DeleteNewsPostScreen({ params }: Props) {
  const { workspace: slug, artist: artistId, item: postId } = await params;
  const { staff } = await requireStaff(slug);
  const post = await editableNewsPost(getDb(), staff, artistId, postId).catch(notFoundOnRefusal);
  const postPath = adminPath(slug, `/artists/${post.artistId}/news/${post.id}`);

  return (
    <>
      <PageHeader title={`Delete ${post.draft.title}?`} back={{ href: postPath, label: post.draft.title }}>
        {post.publishedAt
          ? "This takes it off every Site and deletes it for good. It cannot be undone. To take it down but keep it, unpublish it instead."
          : "This deletes it for good. It cannot be undone."}
      </PageHeader>
      <form method="post" action={`${postPath}/delete/confirm`} className="flex items-center gap-3">
        <Button type="submit" variant="destructive">
          Delete News post
        </Button>
        <Button asChild variant="outline">
          <Link href={postPath}>Cancel</Link>
        </Button>
      </form>
    </>
  );
}
