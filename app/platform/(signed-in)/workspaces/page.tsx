import type { Metadata } from "next";
import Link from "next/link";
import { FilterBar } from "@/admin/components/filter-bar";
import { ListPager } from "@/admin/components/list-pager";
import { PageHeader } from "@/admin/components/page-header";
import { pageSizesOf } from "@/admin/list-page-sizes";
import { readListFilter } from "@/admin/lists/list-filter";
import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { Button } from "@/admin/ui/button";
import { Notice } from "@/admin/components/notice";
import { getDb } from "@/db/client";
import { billText, WorkspaceStatusBadge } from "@/platform/components/workspace-status-badge";
import { requirePlatformStaff } from "@/platform/request-context";
import { listWorkspaces, WORKSPACE_LIST_FILTERS } from "@/platform/workspaces";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export const metadata: Metadata = { title: "Workspaces" };

/** Every Workspace, searchable, with its status, Sites by Plan and monthly bill. Both Platform roles. */
export default async function WorkspacesPage({ searchParams }: Props) {
  const me = await requirePlatformStaff();
  const query = await searchParams;
  const filter = readListFilter(WORKSPACE_LIST_FILTERS, query);
  const listed = await listWorkspaces(getDb(), filter, { page: Number(query.page) || 1, size: pageSizesOf("platform-workspaces").fallback });

  return (
    <>
      <PageHeader
        title="Workspaces"
        actions={
          me.role === "owner" ? (
            <Button asChild>
              <Link href="/workspaces/new">New Workspace</Link>
            </Button>
          ) : null
        }
      />
      {query["view-as"] === "ended" ? <Notice className="mb-6">View as has ended: it ran out of time, its Support access was withdrawn or ran out, or the Workspace closed.</Notice> : null}
      {query["view-as"] === "exited" ? <Notice className="mb-6">You have left View as.</Notice> : null}
      <FilterBar workspace={null} path="/workspaces" id="workspaces" spec={WORKSPACE_LIST_FILTERS} filter={filter} total={listed.total} noun={["Workspace", "Workspaces"]} />
      {listed.total === 0 ? <p className="mb-6">No Workspaces match.</p> : null}
      <Table data-cards="">
        <TableCaption className="sr-only">Workspaces</TableCaption>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">Workspace</TableHead>
            <TableHead scope="col">Status</TableHead>
            <TableHead scope="col" className="text-right">Standard</TableHead>
            <TableHead scope="col" className="text-right">Plus</TableHead>
            <TableHead scope="col" className="text-right">Pro</TableHead>
            <TableHead scope="col" className="text-right">Free Sites</TableHead>
            <TableHead scope="col" className="text-right">Monthly bill (ex-VAT)</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {listed.items.map((w) => (
            <TableRow key={w.id}>
              <TableCell data-card="title">
                <Link href={`/workspaces/${w.id}`} className="font-medium underline underline-offset-4">
                  {w.name}
                </Link>
                <span className="block text-xs text-muted-foreground">{w.slug}</span>
              </TableCell>
              <TableCell data-card="status">
                <WorkspaceStatusBadge status={w.status} />
              </TableCell>
              <TableCell data-label="Standard" className="text-right tabular-nums">{w.sitesByPlan.standard}</TableCell>
              <TableCell data-label="Plus" className="text-right tabular-nums">{w.sitesByPlan.plus}</TableCell>
              <TableCell data-label="Pro" className="text-right tabular-nums">{w.sitesByPlan.pro}</TableCell>
              <TableCell data-label="Free Sites" className="text-right tabular-nums">{w.freeSites}</TableCell>
              <TableCell data-label="Monthly bill (ex-VAT)" className="text-right tabular-nums">{billText(w.monthlyBill)}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <ListPager workspace={null} path="/workspaces" query={filter} list="platform-workspaces" paged={listed} noun={["Workspace", "Workspaces"]} />
    </>
  );
}
