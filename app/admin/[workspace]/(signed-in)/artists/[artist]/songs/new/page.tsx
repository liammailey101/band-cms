import type { Metadata } from "next";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { mediaPickerOptions } from "@/admin/media-options";
import { adminPath, requireStaff } from "@/admin/request-context";
import { SONG_FIELDS, songFormValues } from "@/admin/song-form";
import { Button } from "@/admin/ui/button";
import { nothingOnRefusal, notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { songsArtist } from "@/content/songs";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Add a Song", await searchParams) };
}

/** Add a Song. It is saved as a Draft, to publish from its own screen. */
export default async function NewSongScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const artist = await songsArtist(getDb(), staff, artistId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${artist.id}/songs`);
  const problems = problemsFromQuery(query);
  // For photos in the notes; anyone who can't use the media library gets no Insert photo.
  const media = await mediaPickerOptions(getDb(), staff, slug, artist.id, []).catch(nothingOnRefusal);

  return (
    <>
      <PageHeader title="Add a Song" back={{ href: list, label: `${artist.name}: Songs` }}>
        It is saved as a Draft. Publish it when it is ready to show.
      </PageHeader>
      <FormChecks idPrefix="song" problems={problems}>
        <form method="post" action={`${list}/create`} noValidate className="grid max-w-3xl gap-4">
          <SettingsFields idPrefix="song" fields={SONG_FIELDS} values={songFormValues(null)} problems={problems} media={media} />
          <Button type="submit" className="justify-self-start">
            Save draft
          </Button>
        </form>
      </FormChecks>
    </>
  );
}
