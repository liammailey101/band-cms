import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { fanStoryForReview } from "@/fans/fan-stories";

type Props = { params: Promise<{ workspace: string; artist: string; story: string }> };

export const metadata: Metadata = { title: "Delete fan story" };

/** Confirm before a Fan story and its photos are deleted for good. */
export default async function DeleteFanStoryScreen({ params }: Props) {
  const { workspace: slug, artist: artistId, story: storyId } = await params;
  const { staff } = await requireStaff(slug);
  const story = await fanStoryForReview(getDb(), staff, artistId, storyId).catch(notFoundOnRefusal);
  const storyPath = adminPath(slug, `/artists/${story.artistId}/fan-stories/${story.id}`);

  return (
    <>
      <PageHeader title={`Delete “${story.title}”?`} back={{ href: storyPath, label: story.title }}>
        The story and its photos are deleted for good. It cannot be undone.
      </PageHeader>
      <form method="post" action={`${storyPath}/delete/confirm`} className="flex items-center gap-3">
        <Button type="submit" variant="destructive">
          Delete fan story
        </Button>
        <Button asChild variant="outline">
          <Link href={storyPath}>Cancel</Link>
        </Button>
      </form>
    </>
  );
}
