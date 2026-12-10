import type { Metadata } from "next";
import Link from "next/link";
import { PRESS_FIELDS, pressFormValues } from "@/admin/artist-forms";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { editableArtistProfile } from "@/content/artist-profile";
import { findPressQuote } from "@/content/press";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string; quote: string }>;
  searchParams: Promise<{ error?: string; field?: string; saved?: string; added?: string }>;
};

export const metadata: Metadata = { title: "Edit press quote" };

/** Edit one press quote. */
export default async function PressQuoteScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, quote: quoteId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await editableArtistProfile(db, staff, artistId).catch(notFoundOnRefusal);
  const quote = await findPressQuote(db, staff, artist.id, quoteId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${artist.id}/press`);
  const base = `${list}/${quote.id}`;
  const error = workspaceErrorMessage(query.error);

  return (
    <>
      <PageHeader title={quote.outlet} back={{ href: list, label: `${artist.name}: Press quotes` }} />
      {query.saved || query.added ? <Notice className="mb-6">{query.added ? "Added. It is live on every Site." : "Saved. It is live on every Site."}</Notice> : null}
      <FormError message={error} className="mb-6" />
      <form method="post" action={`${base}/save`} className="grid max-w-3xl gap-4">
        <SettingsFields idPrefix="press" fields={PRESS_FIELDS} values={pressFormValues(quote)} invalid={error && query.field ? { field: query.field, message: error } : null} />
        <div className="flex flex-wrap gap-3">
          <Button type="submit">Save</Button>
          <Button asChild variant="destructive-outline">
            <Link href={`${base}/delete`}>Delete…</Link>
          </Button>
        </div>
      </form>
    </>
  );
}
