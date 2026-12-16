import { NeedsAttentionBadge } from "@/admin/components/needs-attention";
import type { Metadata } from "next";
import Link from "next/link";
import { ContentStatusBadge } from "@/admin/components/content-status-badge";
import { ContentBulk, RowTick } from "@/admin/components/bulk-panels";
import { SelectAllRows } from "@/admin/components/bulk-select";
import { FilterBar } from "@/admin/components/filter-bar";
import { isFiltered, readListFilter } from "@/admin/lists/list-filter";
import { LIST_FILTERS } from "@/admin/lists/list-specs";
import { ContentEmptyList } from "@/admin/components/content-empty-list";
import { Notice } from "@/admin/components/notice";
import { ListPager } from "@/admin/components/list-pager";
import { PageHeader } from "@/admin/components/page-header";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { roleAllows } from "@/admin/permissions";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { formatSiteDay } from "@/content/dates";
import { GIG_STATUS_LABELS, gigsArtist, listGigs, gigsNeedingAttention } from "@/content/gigs";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export const metadata: Metadata = { title: "Gigs" };

/** An Artist's Gigs, newest first, a page at a time, under the standard filter bar. For Editors of the Artist and owners. */
export default async function GigsScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await gigsArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const filter = readListFilter(LIST_FILTERS.gigs, query);
  const found = await listGigs(db, staff, artist.id, { filter, page: await pageRequestFor(db, staff.id, "gigs", query) });
  const attention = await gigsNeedingAttention.among(db, artist.id, found.items.map((item) => item.id));
  const path = `/artists/${artist.id}/gigs`;
  const base = adminPath(slug, path);

  return (
    <>
      <PageHeader
        title={`${artist.name}: Gigs`}
        back={{ href: adminPath(slug), label: "Artists" }}
        actions={
          <Button asChild>
            <Link href={`${base}/new`}>Add a Gig</Link>
          </Button>
        }
      >
        Gigs show on every one of {artist.name}&apos;s Sites that lists them.
      </PageHeader>
      {query.deleted ? <Notice className="mb-6">Gig deleted.</Notice> : null}

      <ContentBulk query={query} filter={filter} base={base} formId="gigs-bulk" noun={["Gig", "Gigs"]} canPublish={roleAllows(artist.access, "publish-content")} total={found.total} />
      {found.total === 0 && !isFiltered(filter) ? (
        <ContentEmptyList
          type="gig"
          artistName={artist.name}
          addHref={`${base}/new`}
          importHref={adminPath(slug, `/artists/${artist.id}/import`)}
          more={
            roleAllows(artist.access, "manage-gig-sync") ? (
              <Button asChild variant="outline">
                <Link href={adminPath(slug, `/artists/${artist.id}/bandsintown`)}>Connect Bandsintown</Link>
              </Button>
            ) : null
          }
        />
      ) : (
        <>
          <FilterBar workspace={slug} path={path} id="gigs" spec={LIST_FILTERS.gigs} filter={filter} total={found.total} noun={["Gig", "Gigs"]} />

          {found.total > 0 ? (
            <>
              <Table data-cards="">
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <SelectAllRows formId="gigs-bulk" />
                    </TableHead>
                    <TableHead scope="col">Date</TableHead>
                    <TableHead scope="col">Gig</TableHead>
                    <TableHead scope="col">Tickets</TableHead>
                    <TableHead scope="col">Publishing</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {found.items.map((gig) => (
                    <TableRow key={gig.id}>
                      <TableCell>
                        <RowTick formId="gigs-bulk" id={gig.id} name={gig.name} />
                      </TableCell>
                      <TableCell className="whitespace-nowrap">{formatSiteDay(gig.date, "short")}</TableCell>
                      <TableCell data-card="title" className="font-medium">
                        <Link href={`${base}/${gig.id}`} className="underline underline-offset-4">
                          {gig.name}
                        </Link>
                      </TableCell>
                      <TableCell>{GIG_STATUS_LABELS[gig.status]}</TableCell>
                      <TableCell data-card="status">
                        <ContentStatusBadge status={gig.editStatus} />
                        {attention.has(gig.id) ? <NeedsAttentionBadge /> : null}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <ListPager workspace={slug} path={path} query={filter} list="gigs" paged={found} noun={["Gig", "Gigs"]} />
            </>
          ) : (
            <p className="text-muted-foreground">No Gigs match these filters.</p>
          )}
        </>
      )}
    </>
  );
}
