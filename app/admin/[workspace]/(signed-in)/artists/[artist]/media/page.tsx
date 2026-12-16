import type { Metadata } from "next";
import Link from "next/link";
import { MEDIA_BULK_ACTIONS } from "@/admin/bulk-actions";
import { BulkArea, RowTick } from "@/admin/components/bulk-panels";
import { FocusOnShow, SelectAllRows } from "@/admin/components/bulk-select";
import { FormError } from "@/admin/components/form-error";
import { TagField, type KnownTag } from "@/admin/components/tag-field";
import { isMediaDetailsProblem, MediaDetailsForm } from "@/admin/components/media-details-form";
import { problemsFromQuery } from "@/admin/forms/problems";
import { MediaUploader } from "@/admin/components/media-uploader";
import { MediaUsageList } from "@/admin/components/media-usage-list";
import { similarTagOf } from "@/media/tag-names";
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
import { LayoutGrid, List, Upload } from "lucide-react";
import { accessToArtist, roleAllows } from "@/admin/permissions";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Badge } from "@/admin/ui/badge";
import { Button } from "@/admin/ui/button";
import { Input } from "@/admin/ui/input";
import { Label } from "@/admin/ui/label";
import { notFoundOnRefusal, WorkspaceError, workspaceErrorMessage } from "@/admin/workspace-error";
import { MEDIA_FILE_ACCEPT, UPLOAD_TAGS_HINT, UPLOAD_TAGS_LABEL } from "@/media/media-display";
import { getDb } from "@/db/client";
import { artistForMedia, duplicatesOf, formatSize, listMedia, mediaThumbnail, mediaWithUsage, needsAltText } from "@/media/media";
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
  const itemQuery = (id: string) => `?${new URLSearchParams({ ...Object.fromEntries(new URLSearchParams(shownQuery)), item: id })}`;
  const itemHref = (id: string) => `${base}${itemQuery(id)}`;
  const panel = isUuid(query.item ?? "") ? await mediaWithUsage(db, staff, artistId, query.item!).catch(panelGone) : null;
  const panelTags = panel ? ((await tagsOfMedia(db, [panel.item.id])).get(panel.item.id) ?? []) : [];
  const canManageTags = roleAllows(await accessToArtist(db, staff, artistId), "manage-tags");
  const uploaded = Number(query.uploaded) || 0;
  // A refused save in the side panel shows there; any other refusal is the upload form's.
  const error = query.item ? null : workspaceErrorMessage(query.error);
  // The upload's own refusals (of a file or its tags) show on the plain form, which names the field.
  const uploadRefused = !!error && (query.field === "file" || query.field === "tags");
  const fileError = error && query.field === "file" ? error : null;
  // An upload of several items that failed part way says how many got in first.
  const addedBeforeError = error ? Number(query.detail) || 0 : 0;
  const empty = items.total === 0 && !isFiltered(filter);
  // The upload panel opens from the header's Upload, stays open to show a refused upload, and is the empty library's way in.
  const showUpload = query.upload === "1" || !!error || empty;

  return (
    <>
      <PageHeader
        title={`${artist.name}: Media library`}
        back={{ href: adminPath(slug), label: "Artists" }}
        actions={
          showUpload ? null : (
            <Button asChild>
              <Link href={`${base}?${new URLSearchParams({ ...filter, upload: "1" })}`}>
                <Upload aria-hidden="true" />
                Upload
              </Link>
            </Button>
          )
        }
      >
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

      {showUpload ? (
        <FocusOnShow labelledBy="add-media-title" className="outline-none" focus={query.upload === "1"}>
        <SectionCard title={empty ? "No media yet: add some" : "Add media"} headingId="add-media-title" className="mb-8">
          <MediaUploader action={`${base}/upload-one`} library={base} known={known} plain={uploadRefused}>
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
                  accept={MEDIA_FILE_ACCEPT}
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
                id="upload-tags"
                label={UPLOAD_TAGS_LABEL}
                hint={UPLOAD_TAGS_HINT}
                initial={[]}
                known={known}
                error={error && query.field === "tags" ? error : null}
                similar={similarTagOf(query)}
              />
              <Button type="submit" className="justify-self-start">
                Upload
              </Button>
            </form>
          </MediaUploader>
          {empty ? null : (
            <Link href={shownQuery ? `${base}?${shownQuery}` : base} className="justify-self-start text-sm font-medium underline underline-offset-4">
              Close
            </Link>
          )}
        </SectionCard>
        </FocusOnShow>
      ) : null}

      <BulkArea query={query} filter={filter} base={base} formId="media-bulk" noun={["item", "items"]} total={items.total} actions={MEDIA_BULK_ACTIONS}>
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

      {empty ? null : (
        <>

      <FilterBar workspace={slug} path={`/artists/${artistId}/media`} id="media" spec={LIST_FILTERS.media} filter={filter} total={items.total} noun={["item", "items"]} />

      {items.total > 0 ? (
        <div className="mb-3 flex flex-wrap items-center gap-x-6 gap-y-2">
        <label className="flex items-center gap-2 text-sm">
          <SelectAllRows formId="media-bulk" />
          <span aria-hidden="true">Select all on this page</span>
        </label>
        <form method="post" action={adminPath(slug, "/list-view")} className="flex items-center gap-2" role="group" aria-label="Show media as">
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
        </div>
      ) : null}

      <div className={panel ? "grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_400px]" : undefined}>
        <div className="min-w-0">
          {items.total === 0 ? (
            <p className="text-muted-foreground">No media matches these filters.</p>
          ) : view === "list" ? (
            <>
              <Table data-cards="">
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
                      <TableCell data-card="title" className="font-medium">
                        <Link href={itemHref(item.id)} className="underline underline-offset-4" aria-current={panel?.item.id === item.id ? "true" : undefined}>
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
                    <Link href={itemHref(item.id)} className="font-medium break-words underline-offset-4 hover:underline" aria-current={panel?.item.id === item.id ? "true" : undefined}>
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
        </div>
        {panel ? (
          <MediaPanel
            key={panel.item.id}
            base={base}
            close={shownQuery ? `${base}?${shownQuery}` : base}
            back={itemQuery(panel.item.id)}
            found={panel}
            tags={panelTags}
            known={known}
            query={query}
            slug={slug}
          />
        ) : null}
      </div>
        </>
      )}
    </>
  );
}

/** The side panel for one item: a big preview, its details edited in place, where it is used, and links to download it or open its own page. */
async function MediaPanel({
  base,
  close,
  back,
  found,
  tags,
  known,
  query,
  slug,
}: {
  base: string;
  close: string;
  back: string;
  found: Awaited<ReturnType<typeof mediaWithUsage>>;
  tags: string[];
  known: KnownTag[];
  query: Record<string, string | undefined>;
  slug: string;
}) {
  const { item, usage, content } = found;
  const files = `${base}/${item.id}/file`;
  const version = `?v=${item.fileVersion}`;
  const problems = problemsFromQuery(query);
  // The details form shows its own problems in an error summary; any other refusal shows here.
  const error = problems.some(isMediaDetailsProblem) ? null : workspaceErrorMessage(query.error);
  return (
    <FocusOnShow labelledBy="media-panel-title" className="grid gap-4 rounded-lg border bg-card p-4 outline-none focus-visible:ring-[3px] focus-visible:ring-ring/50 xl:sticky xl:top-20">
      <div className="flex items-start justify-between gap-3">
        <h2 id="media-panel-title" className="text-lg font-semibold break-words">
          {item.title}
        </h2>
        <Button asChild variant="ghost" size="sm">
          <Link href={close}>
            Close<span className="sr-only"> {item.title}</span>
          </Link>
        </Button>
      </div>
      {query.saved ? <Notice>Saved.</Notice> : null}
      <FormError message={error} />
      <div className="overflow-hidden rounded-md border bg-muted">
        {item.kind === "image" ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={`${files}/w${item.variants.filter((w) => w <= 1024).pop() ?? item.variants[0]}.webp${version}`} alt={item.altText ?? ""} className="w-full" />
        ) : item.kind === "video" ? (
          <video controls preload="metadata" src={`${files}/original${version}`} className="w-full">
            <a href={`${files}/original${version}`}>Download the video</a>
          </video>
        ) : item.kind === "audio" ? (
          <audio controls preload="metadata" src={`${files}/original${version}`} className="w-full p-3" />
        ) : (
          <p className="p-4 text-sm">{item.filename}</p>
        )}
      </div>
      <p className="text-sm text-muted-foreground">{`${item.filename} · ${formatSize(item.size)}${item.width ? ` · ${item.width} × ${item.height} pixels` : ""}`}</p>
      <MediaDetailsForm action={`${base}/${item.id}/save`} item={item} tags={tags} known={known} problems={problems} similar={similarTagOf(query)} back={back} />
      <section aria-labelledby="media-panel-used" className="grid gap-2">
        <h3 id="media-panel-used" className="font-semibold">
          Used in
        </h3>
        <MediaUsageList slug={slug} artistId={item.artistId} usage={usage} content={content} lead="These use it:" />
      </section>
      <p className="flex flex-wrap gap-x-4 gap-y-2 text-sm">
        <a href={item.kind === "image" ? `${files}/w${Math.max(...item.variants)}.webp${version}` : `${files}/original${version}`} className="underline underline-offset-4" download>
          {item.kind === "image" ? "Download (largest size)" : "Download"}
          <span className="sr-only"> {item.filename}</span>
        </a>
        <Link href={`${base}/${item.id}`} className="underline underline-offset-4">
          Replace file, focal point or delete
        </Link>
      </p>
    </FocusOnShow>
  );
}

function addedCount(count: number) {
  return count === 1 ? "1 item added to the library." : `${count} items added to the library.`;
}

/** An item that is gone, or not this Artist's, opens no panel; any other failure is a real error. */
function panelGone(error: unknown): null {
  if (error instanceof WorkspaceError) return null;
  throw error;
}
