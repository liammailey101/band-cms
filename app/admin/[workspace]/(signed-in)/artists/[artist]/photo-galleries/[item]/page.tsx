import type { Metadata } from "next";
import Link from "next/link";
import { ApprovalNotice, itemNotice, PublishButton } from "@/admin/components/approval-controls";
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
import { mediaPickerOptions } from "@/admin/media-options";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Input } from "@/admin/ui/input";
import { Label } from "@/admin/ui/label";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { problemsFromQuery, titleWithProblems } from "@/admin/forms/problems";
import { formatSiteDay } from "@/content/dates";
import { editablePhotoGallery, galleriesArtist } from "@/content/photo-galleries";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string; item: string }>;
  searchParams: Promise<{ error?: string; field?: string; problems?: string; q?: string; saved?: string; published?: string; submitted?: string; unpublished?: string; discarded?: string }>;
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
  const approval = await approvalOf(db, "photo-gallery", gallery.id);
  const search = (query.q ?? "").slice(0, 100);
  const [editor, media] = await Promise.all([
    galleryEditorData(db, staff, slug, artist.id, gallery.draft.photos, search),
    mediaPickerOptions(db, staff, slug, artist.id, gallery.draft.cover ? [gallery.draft.cover] : []),
  ]);
  const list = adminPath(slug, `/artists/${artist.id}/photo-galleries`);
  const base = `${list}/${gallery.id}`;
  const problems = problemsFromQuery(query);
  const problemWith = (field: string) => problems.find((p) => p.field === field);
  const notice = itemNotice(query);
  const canPublish = roleAllows(artist.access, "publish-content");
  const published = gallery.status !== "draft";

  return (
    <>
      <PageHeader title={gallery.draft.title} back={{ href: list, label: `${artist.name}: Photo galleries` }}>
        <span className="mr-2">{formatSiteDay(gallery.draft.date)}</span>
        <ContentStatusBadge status={gallery.status} />
      </PageHeader>
      {notice ? <Notice className="mb-6">{notice}</Notice> : null}
      <ApprovalNotice approval={approval} className="mb-6" />

      {/* The library search is its own form; its fields sit by the photos to add, inside the gallery form, through form="". */}
      <form id="gallery-library-search" method="get" action={base} role="search" aria-label="Search the media library" />

      <FormChecks idPrefix="gallery" problems={problems}>
        <form method="post" action={`${base}/save`} noValidate className="grid max-w-4xl gap-6">
          <SettingsFields idPrefix="gallery" fields={GALLERY_FIELDS} values={galleryFormValues(gallery.draft)} problems={problems} media={media} />
          <PhotoListEditor idPrefix="gallery" photos={editor.photos} error={problemWith("photos")?.message} />

          <fieldset className="grid gap-3">
            <legend className="mb-1 text-base font-semibold">Add photos from the media library</legend>
            <p className="text-sm text-muted-foreground">
              Tick photos to add them at the end when you save. To add new photos,{" "}
              <Link href={editor.libraryPath} className="underline underline-offset-4">
                upload them to the media library
              </Link>{" "}
              first.
            </p>
            <div className="flex flex-wrap items-end gap-3">
              <div className="grid gap-2">
                <Label htmlFor="gallery-library-q">Search the library</Label>
                <Input id="gallery-library-q" name="q" type="search" form="gallery-library-search" defaultValue={search} className="w-64" />
              </div>
              <Button type="submit" variant="secondary" form="gallery-library-search">
                Search
              </Button>
            </div>
            {editor.addable.length === 0 ? (
              <p className="text-sm">{search ? "No other images match." : "Every image in the library is in this gallery."}</p>
            ) : (
              <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-3">
                {editor.addable.map((item) => (
                  <li key={item.id}>
                    <label className="grid cursor-pointer gap-1 rounded-md border p-2 text-sm has-[:checked]:border-primary has-[:checked]:bg-accent">
                      {item.thumbnail ? (
                        // eslint-disable-next-line @next/next/no-img-element
                        <img src={item.thumbnail} alt="" className="aspect-square w-full rounded object-cover" loading="lazy" />
                      ) : null}
                      <span className="flex items-start gap-2">
                        <input type="checkbox" name="addPhoto" value={item.id} className="mt-0.5 size-4 accent-primary" />
                        <span>
                          {item.title}
                          {item.needsAltText ? <span className="block text-destructive">Needs alt text</span> : null}
                        </span>
                      </span>
                    </label>
                  </li>
                ))}
              </ul>
            )}
          </fieldset>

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
          {gallery.hasDraft && published ? (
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
