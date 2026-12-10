import type { Metadata } from "next";
import Link from "next/link";
import { MEMBER_FIELDS, memberFormValues } from "@/admin/artist-forms";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { mediaPickerOptions } from "@/admin/media-options";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { editableArtistProfile } from "@/content/artist-profile";
import { findLineupMember } from "@/content/lineup";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string; member: string }>;
  searchParams: Promise<{ error?: string; field?: string; saved?: string; added?: string }>;
};

export const metadata: Metadata = { title: "Edit Line-up member" };

/** Edit one Line-up member. */
export default async function LineupMemberScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, member: memberId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await editableArtistProfile(db, staff, artistId).catch(notFoundOnRefusal);
  const member = await findLineupMember(db, staff, artist.id, memberId).catch(notFoundOnRefusal);
  const media = await mediaPickerOptions(db, staff, slug, artist.id, member.photo ? [member.photo] : []);
  const list = adminPath(slug, `/artists/${artist.id}/lineup`);
  const base = `${list}/${member.id}`;
  const error = workspaceErrorMessage(query.error);

  return (
    <>
      <PageHeader title={member.name} back={{ href: list, label: `${artist.name}: Line-up` }} />
      {query.saved || query.added ? <Notice className="mb-6">{query.added ? "Added. It is live on every Site." : "Saved. It is live on every Site."}</Notice> : null}
      <FormError message={error} className="mb-6" />
      <form method="post" action={`${base}/save`} className="grid max-w-3xl gap-4">
        <SettingsFields idPrefix="member" fields={MEMBER_FIELDS} values={memberFormValues(member)} invalid={error && query.field ? { field: query.field, message: error } : null} media={media} />
        <div className="flex flex-wrap gap-3">
          <Button type="submit">Save</Button>
          <Button asChild variant="destructive-outline">
            <Link href={`${base}/delete`}>Delete…</Link>
          </Button>
        </div>
      </form>
    </>
  );
}
