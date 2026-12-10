import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { findLineupMember } from "@/content/lineup";
import { getDb } from "@/db/client";

type Props = { params: Promise<{ workspace: string; artist: string; member: string }> };

export const metadata: Metadata = { title: "Delete Line-up member" };

/** Confirm before a Line-up member is deleted from every Site. */
export default async function DeleteLineupMemberScreen({ params }: Props) {
  const { workspace: slug, artist: artistId, member: memberId } = await params;
  const { staff } = await requireStaff(slug);
  const member = await findLineupMember(getDb(), staff, artistId, memberId).catch(notFoundOnRefusal);
  const memberPath = adminPath(slug, `/artists/${member.artistId}/lineup/${member.id}`);

  return (
    <>
      <PageHeader title={`Delete ${member.name}?`} back={{ href: memberPath, label: member.name }}>
        This takes them off every Site for good; their photo stays in the media library. To keep them as a former member, untick &quot;In the current line-up&quot; instead.
      </PageHeader>
      <form method="post" action={`${memberPath}/delete/confirm`} className="flex items-center gap-3">
        <Button type="submit" variant="destructive">
          Delete Line-up member
        </Button>
        <Button asChild variant="outline">
          <Link href={memberPath}>Cancel</Link>
        </Button>
      </form>
    </>
  );
}
