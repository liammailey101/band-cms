import type { Metadata } from "next";
import Link from "next/link";
import { ACTION_LABELS, ANALYTICS_ACTIONS } from "@/analytics/actions";
import { readDayRange, readWorkspaceSort, workspaceAnalytics, type WorkspaceSiteRow, type WorkspaceSort } from "@/analytics/reports";
import { AnalyticsRangeForm } from "@/admin/components/analytics-range";
import { PageHeader } from "@/admin/components/page-header";
import { adminPath, requireOwner } from "@/admin/request-context";
import { Table, TableBody, TableCell, TableFooter, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { notFoundOnRefusal } from "@/admin/workspace-error";
import { formatSiteDate } from "@/content/dates";
import { getDb } from "@/db/client";

type Props = {
  params: Promise<{ workspace: string }>;
  searchParams: Promise<{ from?: string; to?: string; days?: string; sort?: string; dir?: string }>;
};

export const metadata: Metadata = { title: "Workspace analytics" };

const formatCount = (value: number) => value.toLocaleString("en-GB");
const dayLabel = (day: string) => formatSiteDate(new Date(`${day}T12:00:00Z`), "long");

type Column = { sort: WorkspaceSort; label: string; value: (row: Omit<WorkspaceSiteRow, "id" | "name" | "artistName">) => number };
const COLUMNS: Column[] = [
  { sort: "visitors", label: "Visitors", value: (row) => row.visitors },
  { sort: "pageViews", label: "Page views", value: (row) => row.pageViews },
  ...ANALYTICS_ACTIONS.map((action) => ({ sort: action, label: ACTION_LABELS[action], value: (row: Omit<WorkspaceSiteRow, "id" | "name" | "artistName">) => row.actions[action] })),
  { sort: "socialVisits", label: "Visits from Social posts", value: (row) => row.socialVisits },
];

/**
 * Every Plus Site of the Workspace side by side (#190): visitors, page views and what visitors did over
 * a range, sortable by any column, with totals. Workspace owners only.
 */
export default async function WorkspaceAnalyticsScreen({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const query = await searchParams;
  const range = readDayRange(query, new Date());
  const sort = readWorkspaceSort(query);
  const { staff } = await requireOwner(slug);
  const { rows, totals } = await workspaceAnalytics(getDb(), staff, range, sort).catch(notFoundOnRefusal);
  const path = adminPath(slug, "/analytics");
  const rangeQuery: Record<string, string> = query.from && query.to ? { from: range.from, to: range.to } : { days: query.days ?? "28" };

  /** A column heading that sorts by it: most first, or the other way when it is already sorted most first. */
  function SortHeading({ by, label, numeric }: { by: WorkspaceSort; label: string; numeric: boolean }) {
    const active = sort.by === by;
    const descending = active ? !sort.descending : by !== "site";
    const href = `${path}?${new URLSearchParams({ ...rangeQuery, sort: by, dir: descending ? "desc" : "asc" })}`;
    return (
      <TableHead scope="col" aria-sort={active ? (sort.descending ? "descending" : "ascending") : undefined} className={numeric ? "text-right" : undefined}>
        <Link href={href} className="underline underline-offset-4">
          {label}
          <span className="sr-only">{`, sort ${descending ? (numeric ? "most first" : "Z to A") : numeric ? "fewest first" : "A to Z"}`}</span>
          {active ? <span aria-hidden="true">{sort.descending ? " ↓" : " ↑"}</span> : null}
        </Link>
      </TableHead>
    );
  }

  return (
    <>
      <PageHeader title="Workspace analytics">{`Plus Sites · ${dayLabel(range.from)} to ${dayLabel(range.to)}`}</PageHeader>
      <div className="grid gap-6">
        <AnalyticsRangeForm path={path} range={range} query={query} keep={{ sort: sort.by, dir: sort.descending ? "desc" : "asc" }} />
        {rows.length === 0 ? (
          <p className="text-sm text-muted-foreground">
            No Site is on the Plus Plan, so none counts visits. Put a Site on Plus on the <Link href={adminPath(slug, "/billing")} className="underline underline-offset-4">Billing</Link> screen.
          </p>
        ) : (
          <Table>
            <caption className="sr-only">Plus Sites and what their visitors did, sortable by each column</caption>
            <TableHeader>
              <TableRow>
                <SortHeading by="site" label="Site" numeric={false} />
                {COLUMNS.map((column) => (
                  <SortHeading key={column.sort} by={column.sort} label={column.label} numeric />
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.map((row) => (
                <TableRow key={row.id}>
                  <TableHead scope="row" className="font-normal">
                    <Link href={adminPath(slug, `/sites/${row.id}/analytics?${new URLSearchParams(rangeQuery)}`)} className="font-medium underline underline-offset-4">
                      {row.name}
                    </Link>
                    <span className="block text-muted-foreground">{row.artistName}</span>
                  </TableHead>
                  {COLUMNS.map((column) => (
                    <TableCell key={column.sort} className="text-right tabular-nums">
                      {formatCount(column.value(row))}
                    </TableCell>
                  ))}
                </TableRow>
              ))}
            </TableBody>
            <TableFooter>
              <TableRow>
                <TableHead scope="row">{`All ${rows.length} Plus ${rows.length === 1 ? "Site" : "Sites"}`}</TableHead>
                {COLUMNS.map((column) => (
                  <TableCell key={column.sort} className="text-right font-semibold tabular-nums">
                    {formatCount(column.value(totals))}
                  </TableCell>
                ))}
              </TableRow>
            </TableFooter>
          </Table>
        )}
        <p className="max-w-prose text-sm text-muted-foreground">
          Counted without cookies. Visitors adds up each day&apos;s visitors to each Site, so someone who visits two Sites, or comes back another
          day, counts more than once.
        </p>
      </div>
    </>
  );
}
