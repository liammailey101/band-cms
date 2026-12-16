import type { Metadata } from "next";
import Link from "next/link";
import { Notice } from "@/admin/components/notice";
import { FilterBar } from "@/admin/components/filter-bar";
import { isFiltered, readListFilter } from "@/admin/lists/list-filter";
import { LIST_FILTERS } from "@/admin/lists/list-specs";
import { ListPager } from "@/admin/components/list-pager";
import { EmptyList } from "@/admin/components/empty-list";
import { PageHeader } from "@/admin/components/page-header";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { editableArtistProfile } from "@/content/artist-profile";
import { formatSiteDay } from "@/content/dates";
import { listPressQuotes } from "@/content/press";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export const metadata: Metadata = { title: "Press quotes" };

/** The Artist's press quotes, newest first. For Editors of the Artist and owners. */
export default async function PressQuotesScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await editableArtistProfile(db, staff, artistId).catch(notFoundOnRefusal);
  const filter = readListFilter(LIST_FILTERS["press"], query);
  const quotes = await listPressQuotes(db, staff, artist.id, { filter, page: await pageRequestFor(db, staff.id, "press", query) });
  const base = adminPath(slug, `/artists/${artist.id}/press`);

  return (
    <>
      <PageHeader
        title={`${artist.name}: Press quotes`}
        back={{ href: adminPath(slug), label: "Artists" }}
        actions={
          <Button asChild>
            <Link href={`${base}/new`}>Add a press quote</Link>
          </Button>
        }
      >
        Press quotes show on every one of {artist.name}&apos;s Sites that lists them, newest first, as soon as you save.
      </PageHeader>
      {query.deleted ? <Notice className="mb-6">Press quote deleted.</Notice> : null}
      {quotes.total === 0 && !isFiltered(filter) ? (
        <EmptyList
          title="No press quotes yet"
          actions={
            <Button asChild>
              <Link href={`${base}/new`}>Add your first press quote</Link>
            </Button>
          }
        >
          {`Press quotes show on every one of ${artist.name}'s Sites that lists them, newest first, as soon as you save.`}
        </EmptyList>
      ) : (
        <>
          <FilterBar workspace={slug} path={`/artists/${artist.id}/press`} id="press" spec={LIST_FILTERS["press"]} filter={filter} total={quotes.total} noun={["press quote", "press quotes"]} />
          {quotes.total === 0 ? (
            <p className="text-sm text-muted-foreground">No press quotes match these filters.</p>
          ) : (
            <>
              <Table data-cards="">
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">Date</TableHead>
                    <TableHead scope="col">Outlet</TableHead>
                    <TableHead scope="col">Quote</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {quotes.items.map((quote) => (
                    <TableRow key={quote.id}>
                      <TableCell className="whitespace-nowrap">{quote.date ? formatSiteDay(quote.date, "short") : "No date"}</TableCell>
                      <TableCell data-card="title" className="font-medium">
                        <Link href={`${base}/${quote.id}`} className="underline underline-offset-4">
                          {quote.outlet}
                        </Link>
                      </TableCell>
                      <TableCell className="max-w-md truncate">{quote.quote}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <ListPager workspace={slug} path={`/artists/${artist.id}/press`} query={filter} list="press" paged={quotes} noun={["press quote", "press quotes"]} />
            </>
          )}
        </>
      )}
    </>
  );
}
