import { NeedsAttentionNotice } from "@/admin/components/needs-attention";
import type { Metadata } from "next";
import { ApprovalNotice, itemNotice } from "@/admin/components/approval-controls";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { mediaPickerOptions } from "@/admin/media-options";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { SONG_FIELDS, songFormValues } from "@/admin/song-form";
import { nothingOnRefusal, notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { approvalOf } from "@/content/approvals";
import { editableSong, songsArtist, songsNeedingAttention } from "@/content/songs";
import { getDb } from "@/db/client";
import { liveItemAddress } from "@/content/item-preview";
import { headers } from "next/headers";
import { ContentEditor } from "@/admin/components/content-editor";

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
  const attention = (await songsNeedingAttention.among(db, artist.id, [song.id])).get(song.id);
  const approval = await approvalOf(db, "song", song.id);
  const list = adminPath(slug, `/artists/${artist.id}/songs`);
  const base = `${list}/${song.id}`;
  const problems = problemsFromQuery(query);
  // For photos in the notes; anyone who can't use the media library gets no Insert photo.
  const media = await mediaPickerOptions(db, staff, slug, artist.id, []).catch(nothingOnRefusal);
  const notice = itemNotice(query);
  const published = song.status !== "draft";
  const values = songFormValues(song.draft);
  const viewOnSite = await liveItemAddress(db, artist.id, "song", song.id, adminOrigin(await headers()));

  return (
    <>
      <PageHeader title={song.draft.title} back={{ href: list, label: `${artist.name}: Songs` }}>
      </PageHeader>
      {notice ? <Notice className="mb-6">{notice}</Notice> : null}
      <ApprovalNotice approval={approval} className="mb-6" />
      <NeedsAttentionNotice problems={attention} className="mb-6" />

      <FormChecks idPrefix="song" problems={problems}>
        <ContentEditor
          idPrefix="song"
          base={base}
          status={song.status}
          published={published}
          hasDraft={song.hasDraft}
          access={artist.access}
          approval={approval}
          viewOnSite={viewOnSite}
          side={<SettingsFields idPrefix="song" fields={SONG_FIELDS.filter((field) => field.name === "slug")} values={values} problems={problems} />}
        >
          <SettingsFields idPrefix="song" fields={SONG_FIELDS.filter((field) => field.name !== "slug")} values={values} problems={problems} media={media} />
        </ContentEditor>
      </FormChecks>
    </>
  );
}
