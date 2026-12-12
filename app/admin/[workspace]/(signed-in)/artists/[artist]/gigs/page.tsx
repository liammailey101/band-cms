import type { Metadata } from "next";
import Link from "next/link";
import { ContentStatusBadge } from "@/admin/components/content-status-badge";
import { Notice } from "@/admin/components/notice";
import { ListPager } from "@/admin/components/list-pager";
import { PageHeader } from "@/admin/components/page-header";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Input } from "@/admin/ui/input";
import { Label } from "@/admin/ui/label";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { formatSiteDay } from "@/content/dates";
import { GIG_STATUS_LABELS, gigsArtist, listGigs } from "@/content/gigs";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<{ year?: string; venue?: string; page?: string; deleted?: string }>;
};

export const metadata: Metadata = { title: "Gigs" };

/** An Artist's Gigs, newest first, a page at a time, searchable by year and venue. For Editors of the Artist and owners. */
export default async function GigsScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const artist = await gigsArtist(db, staff, artistId).catch(notFoundOnRefusal);
  const found = await listGigs(db, staff, artist.id, { year: query.year, venue: query.venue, page: await pageRequestFor(db, staff.id, "gigs", query) });
  const path = `/artists/${artist.id}/gigs`;
  const base = adminPath(slug, path);

  return (
    <>
      <PageHeader title={`${artist.name}: Gigs`} back={{ href: adminPath(slug), label: "Artists" }}>
        Gigs show on every one of {artist.name}&apos;s Sites that lists them.
      </PageHeader>
      {query.deleted ? <Notice className="mb-6">Gig deleted.</Notice> : null}

      <div className="mb-6 flex flex-wrap items-end gap-3">
        <Button asChild>
          <Link href={`${base}/new`}>Add a Gig</Link>
        </Button>
        <form method="get" action={base} role="search" className="ml-auto flex flex-wrap items-end gap-3">
          <div className="grid gap-2">
            <Label htmlFor="gigs-year">Year</Label>
            <Input id="gigs-year" name="year" inputMode="numeric" maxLength={4} defaultValue={query.year ?? ""} className="w-24" />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="gigs-venue">Venue</Label>
            <Input id="gigs-venue" name="venue" type="search" defaultValue={query.venue ?? ""} className="w-56" />
          </div>
          <Button type="submit" variant="secondary">
            Search
          </Button>
        </form>
      </div>

      {found.total > 0 ? (
        <>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead scope="col">Date</TableHead>
                <TableHead scope="col">Gig</TableHead>
                <TableHead scope="col">Tickets</TableHead>
                <TableHead scope="col">Publishing</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {found.items.map((gig) => (
                <TableRow key={gig.id}>
                  <TableCell className="whitespace-nowrap">{formatSiteDay(gig.date, "short")}</TableCell>
                  <TableCell className="font-medium">
                    <Link href={`${base}/${gig.id}`} className="underline underline-offset-4">
                      {gig.name}
                    </Link>
                  </TableCell>
                  <TableCell>{GIG_STATUS_LABELS[gig.status]}</TableCell>
                  <TableCell>
                    <ContentStatusBadge status={gig.editStatus} />
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
          <ListPager workspace={slug} path={path} query={{ year: query.year, venue: query.venue }} list="gigs" paged={found} noun={["Gig", "Gigs"]} />
        </>
      ) : (
        <p className="text-muted-foreground">{query.year || query.venue ? "No Gigs match that search." : "No Gigs yet."}</p>
      )}
    </>
  );
}
