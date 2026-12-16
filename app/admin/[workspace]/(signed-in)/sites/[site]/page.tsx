import type { Metadata } from "next";
import { headers } from "next/headers";
import Link from "next/link";
import { FilterBar } from "@/admin/components/filter-bar";
import { isFiltered, readListFilter } from "@/admin/lists/list-filter";
import { LIST_FILTERS } from "@/admin/lists/list-specs";
import { ListPager } from "@/admin/components/list-pager";
import { PageStatusBadge } from "@/admin/components/page-status-badge";
import { Badge } from "@/admin/ui/badge";
import { formatSiteDateTime } from "@/content/dates";
import { bookedTakeovers } from "@/sites/home-takeover";
import { siteAddress } from "@/admin/paths";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { adminOrigin, adminPath, requireStaff } from "@/admin/request-context";
import { Button } from "@/admin/ui/button";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { listSitePages, pagesNeedingAttention, siteForDesign } from "@/page-builder/page-builder";
import { SitePagesHeader } from "@/admin/components/site-pages-header";
import { NeedsAttentionBadge } from "@/admin/components/needs-attention";
import { platformDomain } from "@/routing/platform-domain";

type Props = {
  params: Promise<{ workspace: string; site: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export const metadata: Metadata = { title: "Pages" };

/** A Site's Pages (the first tab of its Pages screen), with New Page above them. Designers of the Site's Artist and owners only. */
export default async function SitePagesScreen({ params, searchParams }: Props) {
  const { workspace: slug, site: siteId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const site = await siteForDesign(db, staff, siteId).catch(notFoundOnRefusal);
  const filter = readListFilter(LIST_FILTERS.pages, query);
  const pages = await pageRequestFor(db, staff.id, "pages", query).then((page) => listSitePages(db, staff, siteId, { only: "pages", filter, page }));
  const [attention, takeovers] = await Promise.all([
    pagesNeedingAttention(db, staff, siteId, pages.items.map((page) => page.id)),
    bookedTakeovers(db, siteId, new Date()),
  ]);
  const takeoverBadge = (id: string) => {
    const booked = takeovers.find((t) => t.pageId === id);
    return booked ? <Badge variant="muted">{`Home takeover from ${formatSiteDateTime(booked.startsAt)}`}</Badge> : null;
  };
  const attentionBadge = (id: string) => (attention.has(id) ? <NeedsAttentionBadge /> : null);
  const address = siteAddress(adminOrigin(await headers()), site.subdomain, platformDomain());

  return (
    <>
      <SitePagesHeader
        slug={slug}
        site={site}
        address={address}
        tab="pages"
        actions={
          <Button asChild>
            <Link href={adminPath(slug, `/sites/${site.id}/new`)}>New Page</Link>
          </Button>
        }
      />
      <FilterBar workspace={slug} path={`/sites/${site.id}`} id="pages" spec={LIST_FILTERS.pages} filter={filter} total={pages.total} noun={["Page", "Pages"]} />
      <Table data-cards="">
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Page</TableHead>
            <TableHead scope="col">Address</TableHead>
            <TableHead scope="col">Status</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {pages.items.map((page) => (
            <TableRow key={page.id}>
              <TableCell data-card="title" className="font-medium">
                <Link href={adminPath(slug, `/pages/${page.id}`)} className="underline underline-offset-4">
                  {page.title}
                </Link>
              </TableCell>
              <TableCell data-label="Address">{page.path}</TableCell>
              <TableCell data-card="status">
                <span className="flex flex-wrap gap-2">
                  <PageStatusBadge status={page.status} />
                  {attentionBadge(page.id)}
                  {takeoverBadge(page.id)}
                </span>
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {pages.total === 0 && isFiltered(filter) ? <p className="mt-4 text-muted-foreground">No Pages match these filters.</p> : null}
      <ListPager workspace={slug} path={`/sites/${site.id}`} query={filter} list="pages" paged={pages} noun={["Page", "Pages"]} />
    </>
  );
}
