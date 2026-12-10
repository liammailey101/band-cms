import type { Metadata } from "next";
import { PRESALE_FIELDS, presaleFormValues } from "@/admin/artist-forms";
import { FormError } from "@/admin/components/form-error";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { editableArtistProfile } from "@/content/artist-profile";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string }>;
};

export const metadata: Metadata = { title: "Add a presale code" };

/** Add a presale code. */
export default async function NewPresaleCodeScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await editableArtistProfile(db, staff, artistId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${artist.id}/presale-codes`);
  const error = workspaceErrorMessage(query.error);

  return (
    <>
      <PageHeader title="Add a presale code" back={{ href: list, label: `${artist.name}: Presale codes` }}>
        Signed-in Fans see it on every Site with the Presale codes Component as soon as you save. Nobody else does.
      </PageHeader>
      <FormError message={error} className="mb-6" />
      <form method="post" action={`${list}/create`} className="grid max-w-3xl gap-4">
        <SettingsFields idPrefix="presale" fields={PRESALE_FIELDS} values={presaleFormValues(null)} invalid={error && query.field ? { field: query.field, message: error } : null} />
        <Button type="submit" className="justify-self-start">
          Add presale code
        </Button>
      </form>
    </>
  );
}
