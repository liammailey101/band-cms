import type { Metadata } from "next";
import Link from "next/link";
import { RowTick } from "@/admin/components/bulk-panels";
import { BulkBar, SelectAllRows } from "@/admin/components/bulk-select";
import { FormError } from "@/admin/components/form-error";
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
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal, workspaceErrorMessage } from "@/admin/workspace-error";
import { formatSiteDateTime, formatSiteDay, isoSiteDate } from "@/content/dates";
import { getDb } from "@/db/client";
import type { FanDataRequestKind } from "@/db/schema";
import { listFanDataRequests } from "@/fans/fan-data";
import { listFans } from "@/fans/fan-sign-in";

type Props = {
  params: Promise<{ workspace: string; artist: string }>;
  searchParams: Promise<Record<string, string | undefined>>;
};

export const metadata: Metadata = { title: "Fans" };

const REQUEST_KINDS: Record<FanDataRequestKind, string> = {
  "list-export": "Fan list downloaded",
  "fan-export": "Fan's data downloaded",
  "fan-deletion": "Fan deleted",
};

/**
 * The Artist's Fans, newest first, with their email opt-in and its consent
 * date; the whole list to download, and the record of Fan data requests.
 * For owners and Editors.
 */
export default async function FansScreen({ params, searchParams }: Props) {
  const { workspace: slug, artist: artistId } = await params;
  const query = await searchParams;
  const { staff } = await requireStaff(slug);
  const db = getDb();
  const filter = readListFilter(LIST_FILTERS["fans"], query);
  const { artist, fans } = await listFans(db, staff, artistId, { filter, page: await pageRequestFor(db, staff.id, "fans", query) }).catch(notFoundOnRefusal);
  const requests = await listFanDataRequests(db, staff, artist.id, await pageRequestFor(db, staff.id, "fan-data-requests", { page: query.requestsPage }));
  const path = `/artists/${artist.id}/fans`;
  const base = adminPath(slug, path);

  return (
    <>
      <PageHeader
        title={`${artist.name}: Fans`}
        back={{ href: adminPath(slug), label: "Artists" }}
        actions={
          fans.total > 0 || isFiltered(filter) ? (
            <form method="post" action={`${base}/export`}>
              <Button type="submit" aria-describedby="fans-download-hint">
                Download all Fans (CSV)
              </Button>
            </form>
          ) : null
        }
      >
        Fans join on any of {artist.name}&apos;s Sites with the Fan club Component, and sign in on all of them with the same email.{" "}
        {fans.total === 1 ? "1 Fan" : `${fans.total.toLocaleString("en-GB")} Fans`}.{" "}
        <span id="fans-download-hint">Downloads hold each Fan&apos;s email sign-up and when they agreed, and are recorded below.</span>
      </PageHeader>
      {query.deleted ? <Notice className="mb-6">{`Member ${query.deleted.replace(/\D/g, "")} deleted, with their personal data.`}</Notice> : null}
      <FormError message={workspaceErrorMessage(query.error)} className="mb-6" />
      {fans.total === 0 && !isFiltered(filter) ? (
        <EmptyList title="No Fans yet">
          Add the Fan club Component to a Page of one of {artist.name}&apos;s Sites, and Fans who join there show here.
        </EmptyList>
      ) : (
        <>
          <FilterBar workspace={slug} path={`/artists/${artistId}/fans`} id="fans" spec={LIST_FILTERS["fans"]} filter={filter} total={fans.total} noun={["Fan", "Fans"]} keep={{ requestsPage: query.requestsPage }} />
          {fans.total === 0 ? (
            <p className="text-sm text-muted-foreground">No Fans match these filters.</p>
          ) : (
            <>
              <BulkBar formId="fans-bulk" action={`${base}/export`} back="">
                <input type="hidden" name="ticked" value="yes" />
                <Button type="submit" variant="secondary" size="sm">
                  Download ticked Fans (CSV)
                </Button>
              </BulkBar>
              <Table data-cards="">
                <TableCaption className="sr-only">Fans of {artist.name}, newest first</TableCaption>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-10">
                      <SelectAllRows formId="fans-bulk" />
                    </TableHead>
                    <TableHead scope="col">Email</TableHead>
                    <TableHead scope="col">Member number</TableHead>
                    <TableHead scope="col">Joined</TableHead>
                    <TableHead scope="col">Email sign-up</TableHead>
                    <TableHead scope="col">Last signed in</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {fans.items.map((fan) => (
                    <TableRow key={fan.id}>
                      <TableCell>
                        <RowTick formId="fans-bulk" id={fan.id} name={fan.email} />
                      </TableCell>
                      <TableCell data-card="title" className="font-medium">
                        <Link href={`${base}/${fan.id}`} className="underline underline-offset-4">
                          {fan.email}
                        </Link>
                      </TableCell>
                      <TableCell data-label="Member number" className="tabular-nums">{fan.memberNumber}</TableCell>
                      <TableCell data-label="Joined" className="whitespace-nowrap">{formatSiteDay(isoSiteDate(fan.createdAt), "short")}</TableCell>
                      <TableCell data-label="Email sign-up">
                        {fan.newsletterOptIn && fan.newsletterConsentAt
                          ? `Yes, agreed ${formatSiteDay(isoSiteDate(fan.newsletterConsentAt), "short")}`
                          : "No"}
                      </TableCell>
                      <TableCell data-label="Last signed in" className="whitespace-nowrap">{fan.lastSignedInAt ? formatSiteDay(isoSiteDate(fan.lastSignedInAt), "short") : "Never"}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <ListPager workspace={slug} path={path} query={{ ...filter, requestsPage: query.requestsPage }} list="fans" paged={fans} noun={["Fan", "Fans"]} />
            </>
          )}
        </>
      )}
      <section aria-labelledby="requests-heading" className="mt-10">
        <h2 id="requests-heading" className="mb-2 text-lg">
          Fan data requests
        </h2>
        <p className="mb-4 text-sm text-muted-foreground">Every download of Fans&apos; data and every deletion, kept as the record of meeting UK GDPR requests. Fans are named by member number only.</p>
        {requests.total === 0 ? (
          <p className="text-sm text-muted-foreground">None yet.</p>
        ) : (
          <>
            <Table>
              <TableCaption className="sr-only">Fan data requests, newest first</TableCaption>
              <TableHeader>
                <TableRow>
                  <TableHead scope="col">When (UK time)</TableHead>
                  <TableHead scope="col">What</TableHead>
                  <TableHead scope="col">Member number</TableHead>
                  <TableHead scope="col">By</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {requests.items.map((request) => (
                  <TableRow key={request.id}>
                    <TableCell className="whitespace-nowrap">{formatSiteDateTime(request.createdAt)}</TableCell>
                    <TableCell>
                      {REQUEST_KINDS[request.kind]}
                      {request.kind === "list-export" && request.fanCount !== null ? ` (${request.fanCount} ${request.fanCount === 1 ? "Fan" : "Fans"})` : ""}
                    </TableCell>
                    <TableCell className="tabular-nums">{request.memberNumber ?? "All"}</TableCell>
                    <TableCell>{request.staffName ?? "A former Staff member"}</TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
            <ListPager
              workspace={slug}
              path={path}
              query={{ ...filter, page: query.page }}
              pageParam="requestsPage"
              list="fan-data-requests"
              paged={requests}
              noun={["request", "requests"]}
            />
          </>
        )}
      </section>
    </>
  );
}
