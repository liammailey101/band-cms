import { SaveBar } from "@/admin/components/save-bar";
import type { Metadata } from "next";
import Link from "next/link";
import { MEMBER_FIELDS, memberFormValues } from "@/admin/artist-forms";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { mediaPickerOptions } from "@/admin/media-options";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { editableArtistProfile } from "@/content/artist-profile";
import { findLineupMember, lineupNeedingAttention } from "@/content/lineup";
import { NeedsAttentionNotice } from "@/admin/components/needs-attention";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string; member: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; saved?: string; added?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Edit Line-up member", await searchParams) };
}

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
  const problems = problemsFromQuery(query);
  const attention = (await lineupNeedingAttention(db, artist.id, [member])).get(member.id);

  return (
    <>
      <PageHeader title={member.name} back={{ href: list, label: `${artist.name}: Line-up` }} />
      {query.saved || query.added ? <Notice className="mb-6">{query.added ? "Added. It is live on every Site." : "Saved. It is live on every Site."}</Notice> : null}
      <NeedsAttentionNotice problems={attention} until="saved" className="mb-6" />
      <FormChecks idPrefix="member" problems={problems}>
        <form method="post" action={`${base}/save`} noValidate className="grid max-w-3xl gap-4">
          <SettingsFields idPrefix="member" fields={MEMBER_FIELDS} values={memberFormValues(member)} problems={problems} media={media} />
          <SaveBar>
            <Button type="submit">Save</Button>
            <Button asChild variant="destructive-outline">
              <Link href={`${base}/delete`}>Delete…</Link>
            </Button>
          </SaveBar>
        </form>
      </FormChecks>
    </>
  );
}
