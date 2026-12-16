import { NeedsAttentionBadge } from "@/admin/components/needs-attention";
import type { Metadata } from "next";
import Link from "next/link";
import { ContentStatusBadge } from "@/admin/components/content-status-badge";
import { ContentEmptyList } from "@/admin/components/content-empty-list";
import { Notice } from "@/admin/components/notice";
import { ContentBulk, RowTick } from "@/admin/components/bulk-panels";
import { SelectAllRows } from "@/admin/components/bulk-select";
import { FilterBar } from "@/admin/components/filter-bar";
import { ListPager } from "@/admin/components/list-pager";
import { isFiltered, readListFilter } from "@/admin/lists/list-filter";
import { LIST_FILTERS } from "@/admin/lists/list-specs";
import { PageHeader } from "@/admin/components/page-header";
import { SetGalleryOrderLink } from "@/admin/gallery-order-screen";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { roleAllows } from "@/admin/permissions";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { formatSiteDay } from "@/content/dates";
import { videoGalleriesArtist, listVideoGalleries, videoGalleriesNeedingAttention } from "@/content/video-galleries";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export const metadata: Metadata = { title: "Video galleries" };

/** An Artist's Video galleries, newest first. For Editors of the Artist and owners. */
export default async function VideoGalleriesScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await videoGalleriesArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const filter = readListFilter(LIST_FILTERS["video-galleries"], query);
  const found = await listVideoGalleries(db, staff, artist.id, { filter, page: await pageRequestFor(db, staff.id, "video-galleries", query) });
  const attention = await videoGalleriesNeedingAttention.among(db, artist.id, found.items.map((item) => item.id));
  const base = adminPath(slug, `/artists/${artist.id}/video-galleries`);

  return (
    <>
      <PageHeader
        title={`${artist.name}: Video galleries`}
        back={{ href: adminPath(slug), label: "Artists" }}
        actions={
          <>
            <SetGalleryOrderLink listPath={base} count={found.total} access={artist.access} />
            <Button asChild>
              <Link href={`${base}/new`}>Add a Video gallery</Link>
            </Button>
          </>
        }
      >
        Video galleries show on every one of {artist.name}&apos;s Sites that lists them. Their videos come from YouTube, Vimeo or the media library.
      </PageHeader>
      {query.deleted ? <Notice className="mb-6">Video gallery deleted. Its uploaded videos are still in the media library.</Notice> : null}
      <ContentBulk query={query} filter={filter} base={base} formId="video-galleries-bulk" noun={["video gallery", "video galleries"]} canPublish={roleAllows(artist.access, "publish-content")} total={found.total} />
      {found.total === 0 && !isFiltered(filter) ? (
        <ContentEmptyList type="video-gallery" artistName={artist.name} addHref={`${base}/new`} importHref={adminPath(slug, `/artists/${artist.id}/import`)} />
      ) : (
        <>
          <FilterBar workspace={slug} path={`/artists/${artist.id}/video-galleries`} id="video-galleries" spec={LIST_FILTERS["video-galleries"]} filter={filter} total={found.total} noun={["video gallery", "video galleries"]} />
          {found.total === 0 ? (
            <p className="text-sm text-muted-foreground">No Video galleries match these filters.</p>
          ) : (
            <>
              <Table data-cards="">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <SelectAllRows formId="video-galleries-bulk" />
                    </TableHead>
                    <TableHead scope="col">Date</TableHead>
                    <TableHead scope="col">Title</TableHead>
                    <TableHead scope="col">Videos</TableHead>
                    <TableHead scope="col">Publishing</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {found.items.map((gallery) => (
                    <TableRow key={gallery.id}>
                      <TableCell>
                        <RowTick formId="video-galleries-bulk" id={gallery.id} name={gallery.title} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{formatSiteDay(gallery.date, "short")}</TableCell>
                      <TableCell data-card="title" className="font-medium">
                        <Link href={`${base}/${gallery.id}`} className="underline underline-offset-4">
                          {gallery.title}
                        </Link>
                      </TableCell>
                      <TableCell>{gallery.videoCount}</TableCell>
                      <TableCell data-card="status">
                        <ContentStatusBadge status={gallery.editStatus} />
                        {attention.has(gallery.id) ? <NeedsAttentionBadge /> : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <ListPager workspace={slug} path={`/artists/${artist.id}/video-galleries`} query={filter} list="video-galleries" paged={found} noun={["video gallery", "video galleries"]} />
            </>
          )}
        </>
      )}
    </>
  );
}
