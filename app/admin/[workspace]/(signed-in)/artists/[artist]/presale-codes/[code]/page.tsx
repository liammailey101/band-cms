import type { Metadata } from "next";
import Link from "next/link";
import { PRESALE_FIELDS, presaleFormValues } from "@/admin/artist-forms";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { editableArtistProfile } from "@/content/artist-profile";
import { findPresaleCode } from "@/fans/presale-codes";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string; code: string }>;
  searchParams: Promise<{ error?: string; field?: string; saved?: string; added?: string }>;
};

export const metadata: Metadata = { title: "Edit presale code" };

/** Edit one presale code. */
export default async function PresaleCodeScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, code: codeId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await editableArtistProfile(db, staff, artistId).catch(notFoundOnRefusal);
  const presale = await findPresaleCode(db, staff, artist.id, codeId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${artist.id}/presale-codes`);
  const base = `${list}/${presale.id}`;
  const error = workspaceErrorMessage(query.error);

  return (
    <>
      <PageHeader title={presale.title} back={{ href: list, label: `${artist.name}: Presale codes` }} />
      {query.saved || query.added ? <Notice className="mb-6">{query.added ? "Added. Signed-in Fans see it on every Site." : "Saved. Signed-in Fans see it on every Site."}</Notice> : null}
      <FormError message={error} className="mb-6" />
      <form method="post" action={`${base}/save`} className="grid max-w-3xl gap-4">
        <SettingsFields idPrefix="presale" fields={PRESALE_FIELDS} values={presaleFormValues(presale)} invalid={error && query.field ? { field: query.field, message: error } : null} />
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
