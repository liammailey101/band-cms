import { NeedsAttentionNotice } from "@/admin/components/needs-attention";
import type { Metadata } from "next";
import Link from "next/link";
import { ApprovalNotice, itemNotice } from "@/admin/components/approval-controls";
import { ContentSaveBar } from "@/admin/components/content-save-bar";
import { SOCIAL_NOTICES, SocialPostFields } from "@/admin/components/social-post-fields";
import { socialPanelFor } from "@/social/posts";
import { socialRequestPanelFor } from "@/social/requests";
import { SOCIAL_SEND_AT_FIELD } from "@/admin/social-fields";
import { roleAllows } from "@/admin/permissions";
import { approvalOf } from "@/content/approvals";
import { ContentStatusBadge } from "@/admin/components/content-status-badge";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { PhotoListEditor } from "@/admin/components/photo-list-editor";
import { SectionCard } from "@/admin/components/section-card";
import { SettingsFields } from "@/admin/components/settings-fields";
import { GALLERY_FIELDS, galleryEditorData, galleryFormValues } from "@/admin/gallery-form";
import { MediaPickList } from "@/admin/components/media-pick-list";
import { mediaPickerOptions } from "@/admin/media-options";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { formatSiteDay } from "@/content/dates";
import { editablePhotoGallery, galleriesArtist, photoGalleriesNeedingAttention } from "@/content/photo-galleries";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string; item: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; saved?: string; published?: string; submitted?: string; unpublished?: string; discarded?: string; social?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Edit Photo gallery", await searchParams) };
}

/** Edit a Photo gallery: its details, its photos in order, and photos to add from the media library. Editors of the Artist and owners only. */
export default async function PhotoGalleryScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, item: galleryId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await galleriesArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const gallery = await editablePhotoGallery(db, staff, artist.id, galleryId).catch(notFoundOnRefusal);
  const attention = (await photoGalleriesNeedingAttention.among(db, artist.id, [gallery.id])).get(gallery.id);
  const approval = await approvalOf(db, "photo-gallery", gallery.id);
  const [editor, media] = await Promise.all([
    galleryEditorData(db, staff, slug, artist.id, gallery.draft.photos),
    mediaPickerOptions(db, staff, slug, artist.id, gallery.draft.cover ? [gallery.draft.cover] : []),
  ]);
  const list = adminPath(slug, `/artists/${artist.id}/photo-galleries`);
  const base = `${list}/${gallery.id}`;
  const problems = problemsFromQuery(query);
  const problemWith = (field: string) => problems.find((p) => p.field === field);
  const notice = (query.social && SOCIAL_NOTICES[query.social]) || itemNotice(query);
  const canPublish = roleAllows(artist.access, "publish-content");
  const socialPanel = canPublish ? await socialPanelFor(db, staff, artist.id, "photo-gallery", gallery.id, { hasImage: Boolean(gallery.draft.cover ?? gallery.draft.photos[0]?.media) }) : null;
  const socialRequest = canPublish ? null : await socialRequestPanelFor(db, staff, artist.id, "photo-gallery", gallery.id, { hasImage: Boolean(gallery.draft.cover ?? gallery.draft.photos[0]?.media) });
  const published = gallery.status !== "draft";

  return (
    <>
      <PageHeader title={gallery.draft.title} back={{ href: list, label: `${artist.name}: Photo galleries` }}>
        <span className="mr-2">{formatSiteDay(gallery.draft.date)}</span>
        <ContentStatusBadge status={gallery.status} />
      </PageHeader>
      {notice ? <Notice className="mb-6">{notice}</Notice> : null}
      <ApprovalNotice approval={approval} className="mb-6" />
      <NeedsAttentionNotice problems={attention} className="mb-6" />

      <FormChecks idPrefix="gallery" problems={problems}>
        <form method="post" action={`${base}/save`} noValidate className="grid max-w-4xl gap-6">
          <SettingsFields idPrefix="gallery" fields={GALLERY_FIELDS} values={galleryFormValues(gallery.draft)} problems={problems} media={media} />
          <PhotoListEditor idPrefix="gallery" photos={editor.photos} error={problemWith("photos")?.message} />

          <MediaPickList
            id="gallery-addPhoto"
            name="addPhoto"
            legend="Add photos"
            hint="Choose photos from the media library, or upload new ones; they're added at the end, in the order chosen, when you save."
            accept="image"
            initial={[]}
            browse={media.browse}
            upload={media.upload}
          />

          {socialPanel ? <SocialPostFields panel={socialPanel} idPrefix="gallery" /> : null}
          {socialRequest ? (
            <SocialPostFields
              panel={socialRequest.panel}
              idPrefix="gallery"
              intro="Sent when Staff approve this, or at the time you give if that is later."
              values={socialRequest.request ?? undefined}
              sendAtError={problems.find((p) => p.field === SOCIAL_SEND_AT_FIELD)?.message ?? null}
            />
          ) : null}
          <ContentSaveBar base={base} access={artist.access} approval={approval} />
        </form>
      </FormChecks>

      <SectionCard title="More" className="mt-10 max-w-xl">
        <div className="flex flex-wrap gap-3">
          {gallery.hasDraft && published ? (
            <form method="post" action={`${base}/discard`}>
              <Button type="submit" variant="outline">
                Discard unpublished changes
              </Button>
            </form>
          ) : null}
          {published && socialPanel ? (
            <Button asChild variant="outline">
              <Link href={adminPath(slug, `/artists/${artist.id}/social/post?type=photo-gallery&item=${gallery.id}`)}>Post again…</Link>
            </Button>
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
