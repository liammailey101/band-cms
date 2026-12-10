import type { Metadata } from "next";
import { PRESS_FIELDS, pressFormValues } from "@/admin/artist-forms";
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

export const metadata: Metadata = { title: "Add a press quote" };

/** Add a press quote. */
export default async function NewPressQuoteScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await editableArtistProfile(db, staff, artistId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${artist.id}/press`);
  const error = workspaceErrorMessage(query.error);

  return (
    <>
      <PageHeader title="Add a press quote" back={{ href: list, label: `${artist.name}: Press quotes` }}>
        It shows on every Site that lists press quotes as soon as you save.
      </PageHeader>
      <FormError message={error} className="mb-6" />
      <form method="post" action={`${list}/create`} className="grid max-w-3xl gap-4">
        <SettingsFields idPrefix="press" fields={PRESS_FIELDS} values={pressFormValues(null)} invalid={error && query.field ? { field: query.field, message: error } : null} />
        <Button type="submit" className="justify-self-start">
          Add quote
        </Button>
      </form>
    </>
  );
}
