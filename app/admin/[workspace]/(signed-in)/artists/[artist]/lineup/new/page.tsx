import type { Metadata } from "next";
import { MEMBER_FIELDS, memberFormValues } from "@/admin/artist-forms";
import { FormError } from "@/admin/components/form-error";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { mediaPickerOptions } from "@/admin/media-options";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { editableArtistProfile } from "@/content/artist-profile";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ error?: string; field?: string }>;
};

export const metadata: Metadata = { title: "Add a Line-up member" };

/** Add a Line-up member at the end of the line-up. */
export default async function NewLineupMemberScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await editableArtistProfile(db, staff, artistId).catch(notFoundOnRefusal);
  const media = await mediaPickerOptions(db, staff, slug, artist.id, []);
  const list = adminPath(slug, `/artists/${artist.id}/lineup`);
  const error = workspaceErrorMessage(query.error);

  return (
    <>
      <PageHeader title="Add a Line-up member" back={{ href: list, label: `${artist.name}: Line-up` }}>
        They go at the end of the line-up and show on every Site as soon as you save.
      </PageHeader>
      <FormError message={error} className="mb-6" />
      <form method="post" action={`${list}/create`} className="grid max-w-3xl gap-4">
        <SettingsFields idPrefix="member" fields={MEMBER_FIELDS} values={memberFormValues(null)} invalid={error && query.field ? { field: query.field, message: error } : null} media={media} />
        <Button type="submit" className="justify-self-start">
          Add Line-up member
        </Button>
      </form>
    </>
  );
}
