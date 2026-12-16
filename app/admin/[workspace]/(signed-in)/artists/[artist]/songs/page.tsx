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
import { pageRequestFor } from "@/admin/list-page-sizes";
import { roleAllows } from "@/admin/permissions";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { listSongs, songsArtist, songsNeedingAttention } from "@/content/songs";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export const metadata: Metadata = { title: "Songs" };

/** An Artist's Songs, A to Z. For Editors of the Artist and owners. */
export default async function SongsScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await songsArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const filter = readListFilter(LIST_FILTERS["songs"], query);
  const found = await listSongs(db, staff, artist.id, { filter, page: await pageRequestFor(db, staff.id, "songs", query) });
  const attention = await songsNeedingAttention.among(db, artist.id, found.items.map((item) => item.id));
  const base = adminPath(slug, `/artists/${artist.id}/songs`);

  return (
    <>
      <PageHeader
        title={`${artist.name}: Songs`}
        back={{ href: adminPath(slug), label: "Artists" }}
        actions={
          <Button asChild>
            <Link href={`${base}/new`}>Add a Song</Link>
          </Button>
        }
      >
        Songs show on every one of {artist.name}&apos;s Sites that has a Song layout, and Release tracks of the same title link to them.
      </PageHeader>
      {query.deleted ? <Notice className="mb-6">Song deleted.</Notice> : null}
      <ContentBulk query={query} filter={filter} base={base} formId="songs-bulk" noun={["Song", "Songs"]} canPublish={roleAllows(artist.access, "publish-content")} total={found.total} />
      {found.total === 0 && !isFiltered(filter) ? (
        <ContentEmptyList type="song" artistName={artist.name} addHref={`${base}/new`} importHref={adminPath(slug, `/artists/${artist.id}/import`)} />
      ) : (
        <>
          <FilterBar workspace={slug} path={`/artists/${artist.id}/songs`} id="songs" spec={LIST_FILTERS["songs"]} filter={filter} total={found.total} noun={["Song", "Songs"]} />
          {found.total === 0 ? (
            <p className="text-sm text-muted-foreground">No Songs match these filters.</p>
          ) : (
            <>
              <Table data-cards="">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <SelectAllRows formId="songs-bulk" />
                    </TableHead>
                    <TableHead scope="col">Title</TableHead>
                    <TableHead scope="col">Written by</TableHead>
                    <TableHead scope="col">Publishing</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {found.items.map((song) => (
                    <TableRow key={song.id}>
                      <TableCell>
                        <RowTick formId="songs-bulk" id={song.id} name={song.title} />
                      </TableCell>
                      <TableCell data-card="title" className="font-medium">
                        <Link href={`${base}/${song.id}`} className="underline underline-offset-4">
                          {song.title}
                        </Link>
                      </TableCell>
                      <TableCell>{song.writers}</TableCell>
                      <TableCell data-card="status">
                        <ContentStatusBadge status={song.editStatus} />
                        {attention.has(song.id) ? <NeedsAttentionBadge /> : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <ListPager workspace={slug} path={`/artists/${artist.id}/songs`} query={filter} list="songs" paged={found} noun={["Song", "Songs"]} />
            </>
          )}
        </>
      )}
    </>
  );
}
