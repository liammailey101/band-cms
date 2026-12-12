import type { Metadata } from "next";
import Link from "next/link";
import { MEDIA_BULK_ACTIONS } from "@/admin/bulk-actions";
import { BulkArea, RowTick } from "@/admin/components/bulk-panels";
import { SelectAllRows } from "@/admin/components/bulk-select";
import { FormError } from "@/admin/components/form-error";
import { TagField } from "@/admin/components/tag-field";
import { similarTagOf } from "@/admin/media-tag-form";
import { Notice } from "@/admin/components/notice";
import { FilterBar } from "@/admin/components/filter-bar";
import { isFiltered, readListFilter } from "@/admin/lists/list-filter";
import { LIST_FILTERS } from "@/admin/lists/list-specs";
import { ListPager } from "@/admin/components/list-pager";
import { PageHeader } from "@/admin/components/page-header";
import { SectionCard } from "@/admin/components/section-card";
import { listViewFor, pageRequestFor } from "@/admin/list-page-sizes";
import { isUuid } from "@/admin/uuid";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { formatSiteDay, isoSiteDate } from "@/content/dates";
import { LayoutGrid, List } from "lucide-react";
import { accessToArtist, roleAllows } from "@/admin/permissions";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Input } from "@/admin/ui/input";
import { Label } from "@/admin/ui/label";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { artistForMedia, duplicatesOf, formatSize, listMedia, needsAltText, mediaThumbnail } from "@/media/media";
import { listTags, tagsOfMedia } from "@/media/media-tags";
import { needsTags } from "@/media/tag-names";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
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
  const filter = readListFilter(LIST_FILTERS.media, query);
  const [items, view] = await Promise.all([listMedia(db, staff, artistId, { filter, page: await pageRequestFor(db, staff.id, "media", query) }), listViewFor(db, staff.id, "media")]);
  const duplicates = await duplicatesOf(db, artistId, (query.added ?? "").split(",").filter(isUuid));
  const [known, tagged] = await Promise.all([listTags(db, staff, artistId), tagsOfMedia(db, items.items.map((item) => item.id))]);
  const base = adminPath(slug, `/artists/${artistId}/media`);
  const shownQuery = new URLSearchParams({ ...filter, ...(query.page ? { page: query.page } : {}) }).toString();
  const canManageTags = roleAllows(await accessToArtist(db, staff, artistId), "manage-tags");
  const uploaded = Number(query.uploaded) || 0;
  const error = workspaceErrorMessage(query.error);
  const fileError = error && query.field === "file" ? error : null;
  // An upload of several items that failed part way says how many got in first.
  const addedBeforeError = error ? Number(query.detail) || 0 : 0;

  return (
    <>
      <PageHeader title={`${artist.name}: Media library`} back={{ href: adminPath(slug), label: "Artists" }}>
        Images, video, audio and files for any of {artist.name}&apos;s Sites.
        {canManageTags ? (
          <>
            {" "}
            <Link href={`${base}/tags`} className="underline underline-offset-4">
              Rename, merge or delete tags
            </Link>
            .
          </>
        ) : null}
      </PageHeader>

      {uploaded ? <Notice className="mb-6">{addedCount(uploaded)}</Notice> : null}
      {duplicates.length > 0 ? (
        <Notice className="mb-6">
          <span className="grid gap-1">
            {duplicates.map((copy) => (
              <span key={copy.id}>
                {`This looks like ${copy.earlier.filename}, already in the library: `}
                <Link href={`${base}/${copy.earlier.id}`} className="underline underline-offset-4">
                  {`open ${copy.earlier.filename}`}
                </Link>
                {" or "}
                <Link href={`${base}/${copy.id}/delete`} className="underline underline-offset-4">
                  {`delete the new copy (${copy.filename})`}
                </Link>
                .
              </span>
            ))}
          </span>
        </Notice>
      ) : null}
      {query.deleted ? <Notice className="mb-6">Media deleted.</Notice> : null}

      <SectionCard title="Add media" className="mb-8">
        <form method="post" action={`${base}/upload`} encType="multipart/form-data" className="grid gap-4">
          <FormError message={fileError || query.field === "tags" ? null : error} />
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
          <TagField
            id="media-tags"
            label="Tags for these files"
            hint="Words to find them by, such as live, 1979 or press. Photos and videos need at least one. You can change each file's tags after."
            initial={[]}
            known={known}
            error={error && query.field === "tags" ? error : null}
            similar={similarTagOf(query)}
          />
          <Button type="submit" className="justify-self-start">
            Upload
          </Button>
        </form>
      </SectionCard>

      <FilterBar workspace={slug} path={`/artists/${artistId}/media`} id="media" spec={LIST_FILTERS.media} filter={filter} total={items.total} noun={["item", "items"]} />
      <BulkArea query={query} filter={filter} base={base} formId="media-bulk" noun={["item", "items"]} total={items.total} actions={MEDIA_BULK_ACTIONS}>
        <label className="flex items-center gap-2 text-sm">
          <SelectAllRows formId="media-bulk" />
          <span aria-hidden="true">All on this page</span>
        </label>
        <span className="flex flex-wrap items-center gap-2">
          <Label htmlFor="media-bulk-tags" className="text-sm">
            Tags
          </Label>
          <Input id="media-bulk-tags" name="tags" className="h-9 w-44" aria-describedby="media-bulk-tags-hint" />
          <span id="media-bulk-tags-hint" className="text-xs text-muted-foreground">
            Separate with commas
          </span>
          <Button type="submit" name="action" value="add-tags" variant="secondary" size="sm">
            Add tags
          </Button>
          <Button type="submit" name="action" value="remove-tags" variant="secondary" size="sm">
            Remove tags
          </Button>
        </span>
        <Button type="submit" name="action" value="delete-unused" variant="destructive-outline" size="sm">
          Delete unused
        </Button>
      </BulkArea>

      {items.total > 0 ? (
        <form method="post" action={adminPath(slug, "/list-view")} className="mb-3 flex items-center gap-2" role="group" aria-label="Show media as">
          <input type="hidden" name="list" value="media" />
          <input type="hidden" name="back" value={`/artists/${artistId}/media${shownQuery ? `?${shownQuery}` : ""}`} />
          <span className="text-sm text-muted-foreground" aria-hidden="true">
            Show as
          </span>
          <Button type="submit" name="view" value="grid" variant={view === "grid" ? "secondary" : "ghost"} size="sm" aria-pressed={view === "grid"}>
            <LayoutGrid aria-hidden="true" />
            Grid
          </Button>
          <Button type="submit" name="view" value="list" variant={view === "list" ? "secondary" : "ghost"} size="sm" aria-pressed={view === "list"}>
            <List aria-hidden="true" />
            List
          </Button>
        </form>
      ) : null}

      {items.total === 0 ? (
        <p className="text-muted-foreground">{isFiltered(filter) ? "No media matches these filters." : "No media yet."}</p>
      ) : view === "list" ? (
        <>
          <Table>
            <TableCaption className="sr-only">Media, with details</TableCaption>
            <TableHeader>
              <TableRow>
                <TableHead scope="col" className="w-10">
                  {/* "Select all on this page" is in the bar above. */}
                  <span className="sr-only">Select</span>
                </TableHead>
                <TableHead scope="col" className="w-16">
                  <span className="sr-only">Preview</span>
                </TableHead>
                <TableHead scope="col">Title</TableHead>
                <TableHead scope="col">Type</TableHead>
                <TableHead scope="col">Size</TableHead>
                <TableHead scope="col">Tags</TableHead>
                <TableHead scope="col">Added</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.items.map((item) => (
                <TableRow key={item.id}>
                  <TableCell>
                    <RowTick formId="media-bulk" id={item.id} name={item.title} />
                  </TableCell>
                  <TableCell>
                    {item.kind === "image" ? (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={mediaThumbnail(base, item)!} alt="" className="size-12 rounded object-cover" loading="lazy" />
                    ) : null}
                  </TableCell>
                  <TableCell className="font-medium">
                    <Link href={`${base}/${item.id}`} className="underline underline-offset-4">
                      {item.title}
                    </Link>
                    <span className="block text-xs font-normal text-muted-foreground">{item.filename}</span>
                    {needsAltText(item) ? <Badge variant="destructive">Needs alt text</Badge> : null}
                  </TableCell>
                  <TableCell>{KIND_NAMES[item.kind]}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatSize(item.size)}</TableCell>
                  <TableCell>{tagged.get(item.id)?.join(", ") || (needsTags(item.kind) ? <Badge variant="outline">Untagged</Badge> : "None")}</TableCell>
                  <TableCell className="whitespace-nowrap">{formatSiteDay(isoSiteDate(item.createdAt), "short")}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ListPager workspace={slug} path={`/artists/${artistId}/media`} query={filter} list="media" paged={items} noun={["item", "items"]} />
        </>
      ) : (
        <>
          <ul className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4" aria-label="Media">
            {items.items.map((item) => (
              <li key={item.id} className="relative grid content-start gap-2 rounded-lg border p-3">
                <span className="absolute top-4 left-4 rounded bg-card p-1 shadow-sm">
                  <RowTick formId="media-bulk" id={item.id} name={item.title} />
                </span>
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
                {tagged.get(item.id)?.length ? (
                  <p className="text-sm text-muted-foreground">
                    <span className="sr-only">Tags: </span>
                    {tagged.get(item.id)!.join(", ")}
                  </p>
                ) : needsTags(item.kind) ? (
                  <Badge variant="outline" className="justify-self-start">
                    Untagged
                  </Badge>
                ) : null}
              </li>
            ))}
          </ul>
          <ListPager workspace={slug} path={`/artists/${artistId}/media`} query={filter} list="media" paged={items} noun={["item", "items"]} />
        </>
      )}
    </>
  );
}

function addedCount(count: number) {
  return count === 1 ? "1 item added to the library." : `${count} items added to the library.`;
}
