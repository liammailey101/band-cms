import type { Metadata } from "next";
import Link from "next/link";
import { ContentStatusBadge } from "@/admin/components/content-status-badge";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { SettingsFields } from "@/admin/components/settings-fields";
import { VideoListEditor } from "@/admin/components/video-list-editor";
import { mediaPickerOptions } from "@/admin/media-options";
import { adminPath, requireStaff } from "@/admin/request-context";
import { VIDEO_GALLERY_FIELDS, videoGalleryEditorData, videoGalleryFormValues } from "@/admin/video-gallery-form";
import { Button } from "@/admin/ui/button";
import { Label } from "@/admin/ui/label";
import { Textarea } from "@/admin/ui/textarea";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { formatSiteDay } from "@/content/dates";
import { editableVideoGallery, videoGalleriesArtist } from "@/content/video-galleries";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string; item: string }>;
  searchParams: Promise<{ error?: string; field?: string; detail?: string; saved?: string; published?: string; unpublished?: string; discarded?: string }>;
};

export const metadata: Metadata = { title: "Edit Video gallery" };

const NOTICES = {
  saved: "Draft saved. Visitors see it only after you publish.",
  published: "Published.",
  unpublished: "Unpublished. It is no longer on any Site; it is kept as a Draft.",
  discarded: "Unpublished changes discarded.",
} as const;

/** Edit a Video gallery: its details, its videos in order, and links or uploads to add. Editors of the Artist and owners only. */
export default async function VideoGalleryScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId, item: galleryId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await videoGalleriesArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const gallery = await editableVideoGallery(db, staff, artist.id, galleryId).catch(notFoundOnRefusal);
  const [editor, media] = await Promise.all([
    videoGalleryEditorData(db, staff, slug, artist.id, gallery.draft.videos),
    mediaPickerOptions(db, staff, slug, artist.id, gallery.draft.cover ? [gallery.draft.cover] : []),
  ]);
  const list = adminPath(slug, `/artists/${artist.id}/video-galleries`);
  const base = `${list}/${gallery.id}`;
  const error = workspaceErrorMessage(query.error);
  const invalid = error && query.field ? { field: query.field, message: error } : null;
  const linksInvalid = invalid?.field === "addLinks";
  const notice = (Object.keys(NOTICES) as (keyof typeof NOTICES)[]).find((key) => query[key]);
  const published = gallery.status !== "draft";

  return (
    <>
      <PageHeader title={gallery.draft.title} back={{ href: list, label: `${artist.name}: Video galleries` }}>
        <span className="mr-2">{formatSiteDay(gallery.draft.date)}</span>
        <ContentStatusBadge status={gallery.status} />
      </PageHeader>
      {notice ? <Notice className="mb-6">{NOTICES[notice]}</Notice> : null}
      <FormError message={error} className="mb-6" />

      <form method="post" action={`${base}/save`} className="grid max-w-4xl gap-6">
        <SettingsFields idPrefix="video-gallery" fields={VIDEO_GALLERY_FIELDS} values={videoGalleryFormValues(gallery.draft)} invalid={invalid} media={media} />
        <VideoListEditor
          idPrefix="video-gallery"
          videos={editor.videos}
          captionFiles={editor.captionFiles}
          error={
            invalid?.field === "videos"
              ? { message: invalid.message, video: Number(query.detail) || 0, captions: query.error === "video-captions-invalid" || query.error === "video-needs-captions" }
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
              aria-describedby={linksInvalid ? "video-gallery-addLinks-hint video-gallery-addLinks-error" : "video-gallery-addLinks-hint"}
              aria-invalid={linksInvalid ? true : undefined}
              autoFocus={linksInvalid}
            />
            <p id="video-gallery-addLinks-hint" className="text-sm text-muted-foreground">
              One per line, such as https://www.youtube.com/watch?v=… or https://vimeo.com/…. They are added at the end when you save.
            </p>
            {linksInvalid ? (
              <p id="video-gallery-addLinks-error" className="text-sm font-medium text-destructive">
                {invalid.message}
              </p>
            ) : null}
          </div>
          <fieldset className="grid gap-2">
            <legend className="mb-1 text-sm font-medium">Uploaded videos from the media library</legend>
            <p className="text-sm text-muted-foreground">
              Tick videos to add them at the end when you save. To add new ones,{" "}
              <Link href={editor.libraryPath} className="underline underline-offset-4">
                upload them to the media library
              </Link>{" "}
              first.
            </p>
            {editor.addable.length === 0 ? (
              <p className="text-sm">No other uploaded videos in the library.</p>
            ) : (
              <ul className="grid gap-2 sm:grid-cols-2">
                {editor.addable.map((item) => (
                  <li key={item.id}>
                    <label className="flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-accent">
                      <input type="checkbox" name="addUpload" value={item.id} className="mt-0.5 size-4 accent-primary" />
                      <span>{item.title}</span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>
        </fieldset>

        <div className="flex flex-wrap gap-3">
          <Button type="submit" variant="secondary">
            Save draft
          </Button>
          <Button type="submit" formAction={`${base}/publish`}>
            Save and publish
          </Button>
        </div>
      </form>

      <SectionCard title="More" className="mt-10 max-w-xl">
        <div className="flex flex-wrap gap-3">
          {gallery.hasDraft && published ? (
            <form method="post" action={`${base}/discard`}>
              <Button type="submit" variant="outline">
                Discard unpublished changes
              </Button>
            </form>
          ) : null}
          {published ? (
            <form method="post" action={`${base}/unpublish`}>
              <Button type="submit" variant="outline">
                Unpublish
              </Button>
            </form>
          ) : null}
          <Button asChild variant="destructive">
            <Link href={`${base}/delete`}>Delete…</Link>
          </Button>
        </div>
      </SectionCard>
    </>
  );
}
