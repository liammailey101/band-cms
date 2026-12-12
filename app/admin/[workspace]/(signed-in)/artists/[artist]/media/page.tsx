import type { Metadata } from "next";
import Link from "next/link";
import { FormError } from "@/admin/components/form-error";
import { Notice } from "@/admin/components/notice";
import { ListPager } from "@/admin/components/list-pager";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Input } from "@/admin/ui/input";
import { Label } from "@/admin/ui/label";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { artistForMedia, formatSize, listMedia, needsAltText, mediaThumbnail } from "@/media/media";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ q?: string; error?: string; field?: string; detail?: string; uploaded?: string; deleted?: string; page?: string }>;
};

export const metadata: Metadata = { title: "Media library" };

const KIND_NAMES = { image: "Image", video: "Video", audio: "Audio", file: "File" } as const;

/** An Artist's media library: upload, search and open media. For owners and anyone with a role on the Artist. */
export default async function MediaLibrary({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await artistForMedia(db, staff, artistId).catch(notFoundOnRefusal);
  const items = await listMedia(db, staff, artistId, { query: query.q }, await pageRequestFor(db, staff.id, "media", query));
  const base = adminPath(slug, `/artists/${artistId}/media`);
  const uploaded = Number(query.uploaded) || 0;
  const error = workspaceErrorMessage(query.error);
  const fileError = error && query.field === "file" ? error : null;
  // An upload of several items that failed part way says how many got in first.
  const addedBeforeError = error ? Number(query.detail) || 0 : 0;

  return (
    <>
      <PageHeader title={`${artist.name}: Media library`} back={{ href: adminPath(slug), label: "Artists" }}>
        Images, video, audio and files for any of {artist.name}&apos;s Sites.
      </PageHeader>

      {uploaded ? <Notice className="mb-6">{addedCount(uploaded)}</Notice> : null}
      {query.deleted ? <Notice className="mb-6">Media deleted.</Notice> : null}

      <SectionCard title="Add media" className="mb-8">
        <form method="post" action={`${base}/upload`} encType="multipart/form-data" className="grid gap-4">
          <FormError message={fileError ? null : error} />
          {addedBeforeError ? <Notice>{`${addedCount(addedBeforeError)} The next one was refused:`}</Notice> : null}
          <div className="grid gap-2">
            <Label htmlFor="media-file">Files</Label>
            <Input
              id="media-file"
              name="file"
              type="file"
              multiple
              required
              aria-describedby={fileError ? "media-file-hint media-file-error" : "media-file-hint"}
              aria-invalid={fileError ? true : undefined}
              autoFocus={!!fileError}
              accept="image/jpeg,image/png,image/webp,image/gif,image/avif,video/mp4,video/webm,video/quicktime,audio/mpeg,audio/wav,audio/flac,audio/mp4,application/pdf,application/zip,text/vtt,.vtt"
            />
            <p id="media-file-hint" className="text-sm text-muted-foreground">
              Images (JPEG, PNG, WebP, GIF, AVIF, up to 25 MB), video (up to 250 MB), audio (up to 100 MB), PDF, ZIP or WebVTT captions for videos (up to 50 MB).
              Photos are resized for the web and their location data removed.
            </p>
            {fileError ? (
              <p id="media-file-error" className="text-sm font-medium text-destructive">
                {fileError}
              </p>
            ) : null}
          </div>
          <Button type="submit" className="justify-self-start">
            Upload
          </Button>
        </form>
      </SectionCard>

      <form method="get" action={base} role="search" className="mb-6 flex flex-wrap items-end gap-3">
        <div className="grid gap-2">
          <Label htmlFor="media-search">Search by title</Label>
          <Input id="media-search" name="q" type="search" defaultValue={query.q ?? ""} className="w-72" />
        </div>
        <Button type="submit" variant="secondary">
          Search
        </Button>
        {query.q ? (
          <Link href={base} className="text-sm underline underline-offset-4">
            Show all
          </Link>
        ) : null}
      </form>

      {items.total === 0 ? (
        <p className="text-muted-foreground">{query.q ? "No media matches that search." : "No media yet."}</p>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4" aria-label="Media">
            {items.items.map((item) => (
              <li key={item.id} className="grid content-start gap-2 rounded-lg border p-3">
                <div className="flex aspect-[4/3] items-center justify-center overflow-hidden rounded-md bg-muted">
                  {item.kind === "image" ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img src={mediaThumbnail(base, item)!} alt="" className="h-full w-full object-cover" loading="lazy" />
                  ) : (
                    <span className="text-sm font-medium text-muted-foreground" aria-hidden="true">
                      {item.filename.split(".").pop()?.toUpperCase()}
                    </span>
                  )}
                </div>
                <Link href={`${base}/${item.id}`} className="font-medium break-words underline-offset-4 hover:underline">
                  {item.title}
                </Link>
                <div className="flex flex-wrap items-center gap-2 text-sm text-muted-foreground">
                  <Badge variant="secondary">{KIND_NAMES[item.kind]}</Badge>
                  <span>{formatSize(item.size)}</span>
                  {needsAltText(item) ? <Badge variant="destructive">Needs alt text</Badge> : null}
                </div>
              </li>
            ))}
          </ul>
          <ListPager workspace={slug} path={`/artists/${artistId}/media`} query={{ q: query.q }} list="media" paged={items} noun={["item", "items"]} />
        </>
      )}
    </>
  );
}

function addedCount(count: number) {
  return count === 1 ? "1 item added to the library." : `${count} items added to the library.`;
}
