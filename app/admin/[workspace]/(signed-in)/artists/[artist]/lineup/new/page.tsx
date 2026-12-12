import type { Metadata } from "next";
import { MEMBER_FIELDS, memberFormValues } from "@/admin/artist-forms";
import { FormChecks } from "@/admin/components/form-checks";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { mediaPickerOptions } from "@/admin/media-options";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { editableArtistProfile } from "@/content/artist-profile";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Add a Line-up member", await searchParams) };
}

/** Add a Line-up member at the end of the line-up. */
export default async function NewLineupMemberScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await editableArtistProfile(db, staff, artistId).catch(notFoundOnRefusal);
  const media = await mediaPickerOptions(db, staff, slug, artist.id, []);
  const list = adminPath(slug, `/artists/${artist.id}/lineup`);
  const problems = problemsFromQuery(query);

  return (
    <>
      <PageHeader title="Add a Line-up member" back={{ href: list, label: `${artist.name}: Line-up` }}>
        They go at the end of the line-up and show on every Site as soon as you save.
      </PageHeader>
      <FormChecks idPrefix="member" problems={problems}>
        <form method="post" action={`${list}/create`} noValidate className="grid max-w-3xl gap-4">
          <SettingsFields idPrefix="member" fields={MEMBER_FIELDS} values={memberFormValues(null)} problems={problems} media={media} />
          <Button type="submit" className="justify-self-start">
            Add Line-up member
          </Button>
        </form>
      </FormChecks>
    </>
  );
}
