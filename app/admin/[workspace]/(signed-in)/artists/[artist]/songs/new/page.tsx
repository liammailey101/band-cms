import type { Metadata } from "next";
import { FormError } from "@/admin/components/form-error";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { adminPath, requireStaff } from "@/admin/request-context";
import { SONG_FIELDS, songFormValues } from "@/admin/song-form";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { songsArtist } from "@/content/songs";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string }>;
};

export const metadata: Metadata = { title: "Add a Song" };

/** Add a Song. It is saved as a Draft, to publish from its own screen. */
export default async function NewSongScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const artist = await songsArtist(getDb(), staff, artistId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${artist.id}/songs`);
  const error = workspaceErrorMessage(query.error);

  return (
    <>
      <PageHeader title="Add a Song" back={{ href: list, label: `${artist.name}: Songs` }}>
        It is saved as a Draft. Publish it when it is ready to show.
      </PageHeader>
      <FormError message={error} className="mb-6" />
      <form method="post" action={`${list}/create`} className="grid max-w-3xl gap-4">
        <SettingsFields idPrefix="song" fields={SONG_FIELDS} values={songFormValues(null)} invalid={error && query.field ? { field: query.field, message: error } : null} />
        <Button type="submit" className="justify-self-start">
          Save draft
        </Button>
      </form>
    </>
  );
}
