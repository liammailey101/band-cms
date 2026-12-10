import type { Metadata } from "next";
import { FormError } from "@/admin/components/form-error";
import { PageHeader } from "@/admin/components/page-header";
import { ReleaseFormFields } from "@/admin/components/release-form-fields";
import { mediaPickerOptions } from "@/admin/media-options";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { releasesArtist } from "@/content/releases";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string }>;
};

export const metadata: Metadata = { title: "Add a Release" };

/** Add a Release. It is saved as a Draft, to publish from its own screen. */
export default async function NewReleaseScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await releasesArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const media = await mediaPickerOptions(db, staff, slug, artist.id, []);
  const list = adminPath(slug, `/artists/${artist.id}/releases`);
  const error = workspaceErrorMessage(query.error);

  return (
    <>
      <PageHeader title="Add a Release" back={{ href: list, label: `${artist.name}: Releases` }}>
        It is saved as a Draft. Publish it when it is ready to announce.
      </PageHeader>
      <FormError message={error} className="mb-6" />
      <form method="post" action={`${list}/create`} className="grid max-w-3xl gap-6">
        <ReleaseFormFields draft={null} invalid={error && query.field ? { field: query.field, message: error } : null} media={media} />
        <Button type="submit" className="justify-self-start">
          Save draft
        </Button>
      </form>
    </>
  );
}
