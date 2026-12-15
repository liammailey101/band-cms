import type { Metadata } from "next";
import { FilterBar } from "@/admin/components/filter-bar";
import { ListPager } from "@/admin/components/list-pager";
import { PageHeader } from "@/admin/components/page-header";
import { pageSizesOf } from "@/admin/list-page-sizes";
import { readListFilter } from "@/admin/lists/list-filter";
import { getDb } from "@/db/client";
import { PlatformLogTable } from "@/platform/components/platform-log-table";
import { listPlatformLog, platformLogFilterSpec } from "@/platform/platform-log";
import { requirePlatformStaff } from "@/platform/request-context";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export const metadata: Metadata = { title: "Platform log" };

/** Every change made in the Platform admin, newest first, filtered by Workspace, who made it and kind. Both Platform roles. */
export default async function PlatformLogPage({ searchParams }: Props) {
  await requirePlatformStaff();
  const query = await searchParams;
  const db = getDb();
  const spec = await platformLogFilterSpec(db);
  const filter = readListFilter(spec, query);
  const entries = await listPlatformLog(db, { workspaceId: filter.workspace, platformStaffId: filter.by, kind: filter.kind }, { page: Number(query.page) || 1, size: pageSizesOf("platform-log").fallback });

  return (
    <>
      <PageHeader title="Platform log">Every change made here, who made it and why. Entries can&apos;t be changed and are kept for 6 years.</PageHeader>
      <FilterBar workspace={null} path="/log" id="log" spec={spec} filter={filter} total={entries.total} noun={["entry", "entries"]} />
      <PlatformLogTable entries={entries.items} />
      <ListPager workspace={null} path="/log" query={filter} list="platform-log" paged={entries} noun={["entry", "entries"]} />
    </>
  );
}
