import type { Metadata } from "next";
import Link from "next/link";
import { FilterBar } from "@/admin/components/filter-bar";
import { ListPager } from "@/admin/components/list-pager";
import { PageHeader } from "@/admin/components/page-header";
import { pageSizesOf } from "@/admin/list-page-sizes";
import { readListFilter } from "@/admin/lists/list-filter";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { formatSiteDateTime } from "@/content/dates";
import { getDb } from "@/db/client";
import { requirePlatformStaff } from "@/platform/request-context";
import { HELP_INBOX_FILTERS, helpSubject, listHelpRequests } from "@/support/help-inbox";
import { HelpStatusBadge } from "@/support/help-status-badge";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export const metadata: Metadata = { title: "Help requests" };

/** The Help requests inbox (#276): Get help requests from every Workspace, reply due first. Both Platform roles. */
export default async function HelpRequestsPage({ searchParams }: Props) {
  await requirePlatformStaff();
  const query = await searchParams;
  const filter = readListFilter(HELP_INBOX_FILTERS, query);
  const listed = await listHelpRequests(getDb(), filter, { page: Number(query.page) || 1, size: pageSizesOf("platform-help").fallback });
  const now = new Date();

  return (
    <>
      <PageHeader title="Help requests">Get help requests from every Workspace. Pro Sites get a reply within 1 working day, everyone else within 3.</PageHeader>
      <FilterBar workspace={null} path="/help-requests" id="help-requests" spec={HELP_INBOX_FILTERS} filter={filter} total={listed.total} noun={["request", "requests"]} />
      {listed.total === 0 ? <p className="mb-6">No help requests match.</p> : null}
      <Table data-cards="">
        <TableCaption className="sr-only">Help requests</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Request</TableHead>
            <TableHead scope="col">Workspace</TableHead>
            <TableHead scope="col">Status</TableHead>
            <TableHead scope="col">Reply due</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {listed.items.map((r) => (
            <TableRow key={r.id}>
              <TableCell data-card="title">
                <Link href={`/help-requests/${r.id}`} className="font-medium underline underline-offset-4">
                  {helpSubject(r.message)}
                </Link>
                <span className="block text-xs text-muted-foreground">
                  {`${r.staffName ?? "Former Staff"} · ${formatSiteDateTime(r.createdAt)}${r.priority ? " · Priority" : ""}`}
                </span>
              </TableCell>
              <TableCell>
                <Link href={`/workspaces/${r.workspaceId}`} className="underline underline-offset-4">
                  {r.workspaceName}
                </Link>
              </TableCell>
              <TableCell data-card="status">
                <HelpStatusBadge status={r.status} />
              </TableCell>
              <TableCell>
                {r.replyDue ? (
                  <span className={r.replyDue < now ? "font-medium text-destructive" : undefined}>
                    {`${r.replyDue < now ? "Overdue: " : ""}${formatSiteDateTime(r.replyDue)}`}
                  </span>
                ) : (
                  <span className="text-muted-foreground">Not waiting on us</span>
                )}
              </TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <ListPager workspace={null} path="/help-requests" query={filter} list="platform-help" paged={listed} noun={["request", "requests"]} />
    </>
  );
}
