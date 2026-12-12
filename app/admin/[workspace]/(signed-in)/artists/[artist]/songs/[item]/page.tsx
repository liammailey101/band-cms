import type { Metadata } from "next";
import Link from "next/link";
import { ApprovalNotice, itemNotice, PublishButton } from "@/admin/components/approval-controls";
import { ContentStatusBadge } from "@/admin/components/content-status-badge";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SettingsFields } from "@/admin/components/settings-fields";
import { mediaPickerOptions } from "@/admin/media-options";
import { roleAllows } from "@/admin/permissions";
import { adminPath, requireStaff } from "@/admin/request-context";
import { SONG_FIELDS, songFormValues } from "@/admin/song-form";
import { Button } from "@/admin/ui/button";
import { nothingOnRefusal, notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { approvalOf } from "@/content/approvals";
import { editableSong, songsArtist } from "@/content/songs";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string; item: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; saved?: string; published?: string; submitted?: string; unpublished?: string; discarded?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Edit Song", await searchParams) };
}

/** Edit and publish one Song. Editors of the Artist and owners only. */
export default async function SongScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, item: songId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await songsArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const song = await editableSong(db, staff, artist.id, songId).catch(notFoundOnRefusal);
  const approval = await approvalOf(db, "song", song.id);
  const list = adminPath(slug, `/artists/${artist.id}/songs`);
  const base = `${list}/${song.id}`;
  const problems = problemsFromQuery(query);
  // For photos in the notes; anyone who can't use the media library gets no Insert photo.
  const media = await mediaPickerOptions(db, staff, slug, artist.id, []).catch(nothingOnRefusal);
  const notice = itemNotice(query);
  const canPublish = roleAllows(artist.access, "publish-content");
  const published = song.status !== "draft";

  return (
    <>
      <PageHeader title={song.draft.title} back={{ href: list, label: `${artist.name}: Songs` }}>
        <ContentStatusBadge status={song.status} />
      </PageHeader>
      {notice ? <Notice className="mb-6">{notice}</Notice> : null}
      <ApprovalNotice approval={approval} className="mb-6" />

      <FormChecks idPrefix="song" problems={problems}>
        <form method="post" action={`${base}/save`} noValidate className="grid max-w-3xl gap-4">
          <SettingsFields idPrefix="song" fields={SONG_FIELDS} values={songFormValues(song.draft)} problems={problems} media={media} />
          <div className="flex flex-wrap gap-3">
            <Button type="submit" variant="secondary">
              Save draft
            </Button>
            <PublishButton base={base} access={artist.access} />
          </div>
        </form>
      </FormChecks>

      <SectionCard title="More" className="mt-10 max-w-xl">
        <div className="flex flex-wrap gap-3">
          {song.hasDraft && published ? (
            <form method="post" action={`${base}/discard`}>
              <Button type="submit" variant="outline">
                Discard unpublished changes
              </Button>
            </form>
          ) : null}
          {published && canPublish ? (
            <form method="post" action={`${base}/unpublish`}>
              <Button type="submit" variant="outline">
                Unpublish
              </Button>
            </form>
          ) : null}
          {!published || canPublish ? (
            <Button asChild variant="destructive-outline">
              <Link href={`${base}/delete`}>Delete…</Link>
            </Button>
          ) : null}
        </div>
      </SectionCard>
    </>
  );
}
