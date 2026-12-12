import type { Metadata } from "next";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { NEW_GALLERY_FIELDS } from "@/admin/gallery-form";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { galleriesArtist } from "@/content/photo-galleries";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Add a Photo gallery", await searchParams) };
}

/** Start a Photo gallery from its title and date; photos are added on its own screen. */
export default async function NewPhotoGalleryScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const artist = await galleriesArtist(getDb(), staff, artistId).catch(notFoundOnRefusal);
  const list = adminPath(slug, `/artists/${artist.id}/photo-galleries`);
  const problems = problemsFromQuery(query);

  return (
    <>
      <PageHeader title="Add a Photo gallery" back={{ href: list, label: `${artist.name}: Photo galleries` }}>
        Give it a title and date, then add photos from the media library. It is saved as a Draft.
      </PageHeader>
      <FormChecks idPrefix="gallery" problems={problems}>
        <form method="post" action={`${list}/create`} noValidate className="grid max-w-3xl gap-4">
          <SettingsFields idPrefix="gallery" fields={NEW_GALLERY_FIELDS} values={{}} problems={problems} />
          <Button type="submit" className="justify-self-start">
            Continue to photos
          </Button>
        </form>
      </FormChecks>
    </>
  );
}
