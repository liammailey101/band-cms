import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { findPressQuote } from "@/content/press";
import { getDb } from "@/db/client";

type Props = { params: Promise<{ workspace: string; artist: string; quote: string }> };

export const metadata: Metadata = { title: "Delete press quote" };

/** Confirm before a press quote is deleted from every Site. */
export default async function DeletePressQuoteScreen({ params }: Props) {
  const { workspace: slug, artist: artistId, quote: quoteId } = await params;
  const { staff } = await requireStaff(slug);
  const quote = await findPressQuote(getDb(), staff, artistId, quoteId).catch(notFoundOnRefusal);
  const quotePath = adminPath(slug, `/artists/${quote.artistId}/press/${quote.id}`);

  return (
    <>
      <PageHeader title={`Delete the ${quote.outlet} quote?`} back={{ href: quotePath, label: quote.outlet }}>
        This takes it off every Site for good. It cannot be undone.
      </PageHeader>
      <form method="post" action={`${quotePath}/delete/confirm`} className="flex items-center gap-3">
        <Button type="submit" variant="destructive">
          Delete press quote
        </Button>
        <Button asChild variant="outline">
          <Link href={quotePath}>Cancel</Link>
        </Button>
      </form>
    </>
  );
}
