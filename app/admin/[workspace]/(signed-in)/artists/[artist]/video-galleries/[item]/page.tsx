import { NeedsAttentionNotice } from "@/admin/components/needs-attention";
import type { Metadata } from "next";
import { ApprovalNotice, itemNotice } from "@/admin/components/approval-controls";
import { SOCIAL_NOTICES, SocialPostFields } from "@/admin/components/social-post-fields";
import { socialPanelFor } from "@/social/posts";
import { socialRequestPanelFor } from "@/social/requests";
import { SOCIAL_SEND_AT_FIELD } from "@/admin/social-fields";
import { roleAllows } from "@/admin/permissions";
import { approvalOf } from "@/content/approvals";
import { FormChecks } from "@/admin/components/form-checks";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SettingsFields } from "@/admin/components/settings-fields";
import { VideoListEditor, type VideoField } from "@/admin/components/video-list-editor";
import { MediaPickList } from "@/admin/components/media-pick-list";
import { mediaPickerOptions } from "@/admin/media-options";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { VIDEO_GALLERY_FIELDS, videoGalleryEditorData, videoGalleryFormValues } from "@/admin/video-gallery-form";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { formatSiteDay } from "@/content/dates";
import { editableVideoGallery, videoGalleriesArtist, videoGalleriesNeedingAttention } from "@/content/video-galleries";
import { getDb } from "@/db/client";
import { liveItemAddress } from "@/content/item-preview";
import { headers } from "next/headers";
import { ContentEditor } from "@/admin/components/content-editor";

type Props = {
  params: Promise<{ workspace: string; artist: string; item: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; detail?: string; saved?: string; published?: string; submitted?: string; unpublished?: string; discarded?: string; social?: string }>;
};

export async function generateMetadata({ searchParams }: Pick<Props, "searchParams">): Promise<Metadata> {
  return { title: titleWithProblems("Edit Video gallery", await searchParams) };
}

/** The gallery fields shown in the Publishing panel, beside the rest. */
const PANEL: ReadonlySet<string> = new Set(["cover", "slug"]);

/** Edit a Video gallery: its details, its videos in order, and links or uploads to add. Editors of the Artist and owners only. */
export default async function VideoGalleryScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, item: galleryId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await videoGalleriesArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const gallery = await editableVideoGallery(db, staff, artist.id, galleryId).catch(notFoundOnRefusal);
  const attention = (await videoGalleriesNeedingAttention.among(db, artist.id, [gallery.id])).get(gallery.id);
  const approval = await approvalOf(db, "video-gallery", gallery.id);
  const [editor, media] = await Promise.all([
    videoGalleryEditorData(db, staff, slug, artist.id, gallery.draft.videos),
    mediaPickerOptions(db, staff, slug, artist.id, [...(gallery.draft.cover ? [gallery.draft.cover] : []), ...gallery.draft.videos.flatMap((video) => (video.captions ? [video.captions] : []))]),
  ]);
  const list = adminPath(slug, `/artists/${artist.id}/video-galleries`);
  const base = `${list}/${gallery.id}`;
  const problems = problemsFromQuery(query);
  const problemWith = (field: string) => problems.find((p) => p.field === field);
  const linksProblem = problemWith("addLinks");
  const videosProblem = problemWith("videos");
  const notice = (query.social && SOCIAL_NOTICES[query.social]) || itemNotice(query);
  const canPublish = roleAllows(artist.access, "publish-content");
  const socialPanel = canPublish ? await socialPanelFor(db, staff, artist.id, "video-gallery", gallery.id, { hasImage: Boolean(gallery.draft.cover), hasVideo: gallery.draft.videos.some((video) => video.source === "upload") }) : null;
  const socialRequest = canPublish ? null : await socialRequestPanelFor(db, staff, artist.id, "video-gallery", gallery.id, { hasImage: Boolean(gallery.draft.cover) });
  const published = gallery.status !== "draft";
  const values = videoGalleryFormValues(gallery.draft);
  const viewOnSite = await liveItemAddress(db, artist.id, "video-gallery", gallery.id, adminOrigin(await headers()));

  return (
    <>
      <PageHeader title={gallery.draft.title} back={{ href: list, label: `${artist.name}: Video galleries` }}>
        <span className="mr-2">{formatSiteDay(gallery.draft.date)}</span>
      </PageHeader>
      {notice ? <Notice className="mb-6">{notice}</Notice> : null}
      <ApprovalNotice approval={approval} className="mb-6" />
      <NeedsAttentionNotice problems={attention} className="mb-6" />

      <FormChecks idPrefix="video-gallery" problems={problems}>
        <ContentEditor
          idPrefix="video-gallery"
          base={base}
          status={gallery.status}
          published={published}
          hasDraft={gallery.hasDraft}
          access={artist.access}
          approval={approval}
          viewOnSite={viewOnSite}
          postAgainHref={published && socialPanel ? adminPath(slug, `/artists/${artist.id}/social/post?type=video-gallery&item=${gallery.id}`) : null}
          side={<SettingsFields idPrefix="video-gallery" fields={VIDEO_GALLERY_FIELDS.filter((field) => PANEL.has(field.name))} values={values} problems={problems} media={media} />}
        >
          <SettingsFields idPrefix="video-gallery" fields={VIDEO_GALLERY_FIELDS.filter((field) => !PANEL.has(field.name))} values={values} problems={problems} media={media} />
          <VideoListEditor
            idPrefix="video-gallery"
            videos={editor.videos}
            captions={media}
            error={
              videosProblem
                ? { message: videosProblem.message, video: Number(query.detail) || 0, field: videoErrorField(videosProblem.code) }
                : undefined
            }
          />

          <fieldset className="grid gap-3">
            <legend className="mb-1 text-base font-semibold">Add videos</legend>
            <div className="grid gap-2">
              <Label htmlFor="video-gallery-addLinks">YouTube or Vimeo links</Label>
              <Textarea
                id="video-gallery-addLinks"
                name="addLinks"
                rows={3}
                aria-describedby={linksProblem ? "video-gallery-addLinks-hint video-gallery-addLinks-error" : "video-gallery-addLinks-hint"}
                aria-invalid={linksProblem ? true : undefined}
              />
              <p id="video-gallery-addLinks-hint" className="text-sm text-muted-foreground">
                One per line, such as https://www.youtube.com/watch?v=… or https://vimeo.com/…. They are added at the end when you save.
              </p>
              {linksProblem ? (
                <p id="video-gallery-addLinks-error" className="text-sm font-medium text-destructive">
                  {linksProblem.message}
                </p>
              ) : null}
            </div>
            <MediaPickList
              id="video-gallery-addUpload"
              name="addUpload"
              legend="Uploaded videos"
              hint="Choose videos from the media library, or upload new ones; they're added at the end, in the order chosen, when you save."
              accept="video"
              initial={[]}
              browse={media.browse}
              upload={media.upload}
            />
          </fieldset>

          {socialPanel ? <SocialPostFields panel={socialPanel} idPrefix="video-gallery" /> : null}
          {socialRequest ? (
            <SocialPostFields
              panel={socialRequest.panel}
              idPrefix="video-gallery"
              intro="Sent when Staff approve this, or at the time you give if that is later."
              values={socialRequest.request ?? undefined}
              sendAtError={problems.find((p) => p.field === SOCIAL_SEND_AT_FIELD)?.message ?? null}
            />
          ) : null}
        </ContentEditor>
      </FormChecks>

    </>
  );
}

/** Which of a video's inputs a refusal is about, to take the focus. */
function videoErrorField(code: string | undefined): VideoField {
  if (code === "video-captions-invalid" || code === "video-needs-captions") return "captions";
  return code === "video-date-invalid" ? "date" : "title";
}
