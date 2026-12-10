import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { findFan } from "@/fans/fan-data";

type Props = { params: Promise<{ workspace: string; artist: string; fan: string }> };

export const metadata: Metadata = { title: "Delete Fan" };

/** Confirm before a Fan and their personal data are deleted for good. */
export default async function DeleteFanScreen({ params }: Props) {
  const { workspace: slug, artist: artistId, fan: fanId } = await params;
  const { staff } = await requireStaff(slug);
  const fan = await findFan(getDb(), staff, artistId, fanId).catch(notFoundOnRefusal);
  const fanPath = adminPath(slug, `/artists/${fan.artistId}/fans/${fan.id}`);

  return (
    <>
      <PageHeader title={`Delete ${fan.email}?`} back={{ href: fanPath, label: fan.email }}>
        This deletes their fan club account and sign-ins, their fan stories and photos, and the invitations they sent or were sent. It cannot be undone. Their member number is not
        given to anyone else.
      </PageHeader>
      <form method="post" action={`${fanPath}/delete/confirm`} className="flex items-center gap-3">
        <Button type="submit" variant="destructive">
          Delete Fan and their data
        </Button>
        <Button asChild variant="outline">
          <Link href={fanPath}>Cancel</Link>
        </Button>
      </form>
    </>
  );
}
