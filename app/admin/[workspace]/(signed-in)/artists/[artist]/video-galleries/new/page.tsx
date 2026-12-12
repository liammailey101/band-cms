import type { Metadata } from "next";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { NEW_VIDEO_GALLERY_FIELDS } from "@/admin/video-gallery-form";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { videoGalleriesArtist } from "@/content/video-galleries";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Add a Video gallery", await searchParams) };
}

/** Start a Video gallery from its title and date; videos are added on its own screen. */
export default async function NewVideoGalleryScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const artist = await videoGalleriesArtist(getDb(), staff, artistId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${artist.id}/video-galleries`);
  const problems = problemsFromQuery(query);

  return (
    <>
      <PageHeader title="Add a Video gallery" back={{ href: list, label: `${artist.name}: Video galleries` }}>
        Give it a title and date, then add videos from YouTube, Vimeo or the media library. It is saved as a Draft.
      </PageHeader>
      <FormChecks idPrefix="gallery" problems={problems}>
        <form method="post" action={`${list}/create`} noValidate className="grid max-w-3xl gap-4">
          <SettingsFields idPrefix="gallery" fields={NEW_VIDEO_GALLERY_FIELDS} values={{}} problems={problems} />
          <Button type="submit" className="justify-self-start">
            Continue to videos
          </Button>
        </form>
      </FormChecks>
    </>
  );
}
