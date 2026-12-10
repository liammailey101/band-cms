import type { Metadata } from "next";
import { FormError } from "@/admin/components/form-error";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { NEW_VIDEO_GALLERY_FIELDS } from "@/admin/video-gallery-form";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { videoGalleriesArtist } from "@/content/video-galleries";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string }>;
};

export const metadata: Metadata = { title: "Add a Video gallery" };

/** Start a Video gallery from its title and date; videos are added on its own screen. */
export default async function NewVideoGalleryScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const artist = await videoGalleriesArtist(getDb(), staff, artistId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${artist.id}/video-galleries`);
  const error = workspaceErrorMessage(query.error);

  return (
    <>
      <PageHeader title="Add a Video gallery" back={{ href: list, label: `${artist.name}: Video galleries` }}>
        Give it a title and date, then add videos from YouTube, Vimeo or the media library. It is saved as a Draft.
      </PageHeader>
      <FormError message={error} className="mb-6" />
      <form method="post" action={`${list}/create`} className="grid max-w-3xl gap-4">
        <SettingsFields idPrefix="gallery" fields={NEW_VIDEO_GALLERY_FIELDS} values={{}} invalid={error && query.field ? { field: query.field, message: error } : null} />
        <Button type="submit" className="justify-self-start">
          Continue to videos
        </Button>
      </form>
    </>
  );
}
