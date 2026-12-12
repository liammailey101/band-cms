import type { Metadata } from "next";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { ReleaseFormFields } from "@/admin/components/release-form-fields";
import { mediaPickerOptions } from "@/admin/media-options";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { releasesArtist } from "@/content/releases";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Add a Release", await searchParams) };
}

/** Add a Release. It is saved as a Draft, to publish from its own screen. */
export default async function NewReleaseScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await releasesArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const media = await mediaPickerOptions(db, staff, slug, artist.id, []);
  const list = adminPath(slug, `/artists/${artist.id}/releases`);
  const problems = problemsFromQuery(query);

  return (
    <>
      <PageHeader title="Add a Release" back={{ href: list, label: `${artist.name}: Releases` }}>
        It is saved as a Draft. Publish it when it is ready to announce.
      </PageHeader>
      <FormChecks idPrefix="release" problems={problems}>
        <form method="post" action={`${list}/create`} noValidate className="grid max-w-3xl gap-6">
          <ReleaseFormFields draft={null} problems={problems} media={media} />
          <Button type="submit" className="justify-self-start">
            Save draft
          </Button>
        </form>
      </FormChecks>
    </>
  );
}
