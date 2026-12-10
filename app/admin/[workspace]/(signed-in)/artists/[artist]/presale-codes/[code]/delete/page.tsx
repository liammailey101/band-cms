import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { findPresaleCode } from "@/fans/presale-codes";
import { getDb } from "@/db/client";

type Props = { params: Promise<{ workspace: string; artist: string; code: string }> };

export const metadata: Metadata = { title: "Delete presale code" };

/** Confirm before a presale code is deleted from every Site. */
export default async function DeletePresaleCodeScreen({ params }: Props) {
  const { workspace: slug, artist: artistId, code: codeId } = await params;
  const { staff } = await requireStaff(slug);
  const presale = await findPresaleCode(getDb(), staff, artistId, codeId).catch(notFoundOnRefusal);
  const codePath = adminPath(slug, `/artists/${presale.artistId}/presale-codes/${presale.id}`);

  return (
    <>
      <PageHeader title={`Delete the presale code “${presale.title}”?`} back={{ href: codePath, label: presale.title }}>
        Fans stop seeing it on every Site. It cannot be undone.
      </PageHeader>
      <form method="post" action={`${codePath}/delete/confirm`} className="flex items-center gap-3">
        <Button type="submit" variant="destructive">
          Delete presale code
        </Button>
        <Button asChild variant="outline">
          <Link href={codePath}>Cancel</Link>
        </Button>
      </form>
    </>
  );
}
