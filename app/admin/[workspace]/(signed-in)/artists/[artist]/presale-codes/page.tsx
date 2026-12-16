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
import { formatSiteDay } from "@/content/dates";
import { getDb } from "@/db/client";
import { listPresaleCodes, presaleCodeProblems, presaleCodesArtist } from "@/fans/presale-codes";
import { NeedsAttentionBadge } from "@/admin/components/needs-attention";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export const metadata: Metadata = { title: "Presale codes" };

/** The Artist's presale codes, newest first. For owners and Editors of the Artist. */
export default async function PresaleCodesScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await presaleCodesArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const filter = readListFilter(LIST_FILTERS["presale-codes"], query);
  const codes = await listPresaleCodes(db, staff, artist.id, { filter, page: await pageRequestFor(db, staff.id, "presale-codes", query) });
  const base = adminPath(slug, `/artists/${artist.id}/presale-codes`);

  return (
    <>
      <PageHeader
        title={`${artist.name}: Presale codes`}
        back={{ href: adminPath(slug), label: "Artists" }}
        actions={
          <Button asChild>
            <Link href={`${base}/new`}>Add a presale code</Link>
          </Button>
        }
      >
        Only Fans signed in to {artist.name}&apos;s fan club see these, on any Site with the Presale codes Component, as soon as you save.
      </PageHeader>
      {query.deleted ? <Notice className="mb-6">Presale code deleted.</Notice> : null}
      {codes.total === 0 && !isFiltered(filter) ? (
        <EmptyList
          title="No presale codes yet"
          actions={
            <Button asChild>
              <Link href={`${base}/new`}>Add your first presale code</Link>
            </Button>
          }
        >
          {`Only Fans signed in to ${artist.name}'s fan club see these, on any Site with the Presale codes Component.`}
        </EmptyList>
      ) : (
        <>
          <FilterBar workspace={slug} path={`/artists/${artist.id}/presale-codes`} id="presale-codes" spec={LIST_FILTERS["presale-codes"]} filter={filter} total={codes.total} noun={["presale code", "presale codes"]} />
          {codes.total === 0 ? (
            <p className="text-sm text-muted-foreground">No presale codes match these filters.</p>
          ) : (
            <>
              <Table data-cards="">
                <TableHeader>
                  <TableRow>
                    <TableHead scope="col">What it&apos;s for</TableHead>
                    <TableHead scope="col">Code</TableHead>
                    <TableHead scope="col">Last day shown</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {codes.items.map((code) => (
                    <TableRow key={code.id}>
                      <TableCell data-card="title" className="font-medium">
                        <Link href={`${base}/${code.id}`} className="underline underline-offset-4">
                          {code.title}
                        </Link>
                        {presaleCodeProblems(code).length > 0 ? (
                          <>
                            {" "}
                            <NeedsAttentionBadge />
                          </>
                        ) : null}
                      </TableCell>
                      <TableCell className="font-mono">{code.code}</TableCell>
                      <TableCell className="whitespace-nowrap">{code.showUntil ? formatSiteDay(code.showUntil, "short") : "Until deleted"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <ListPager workspace={slug} path={`/artists/${artist.id}/presale-codes`} query={filter} list="presale-codes" paged={codes} noun={["presale code", "presale codes"]} />
            </>
          )}
        </>
      )}
    </>
  );
}
