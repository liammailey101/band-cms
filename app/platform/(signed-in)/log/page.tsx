import type { Metadata } from "next";
import { PageHeader } from "@/admin/components/page-header";
import { SelectField } from "@/admin/components/select-field";
import { Button } from "@/admin/ui/button";
import { isUuid } from "@/admin/uuid";
import { getDb } from "@/db/client";
import { workspaces } from "@/db/schema";
import { PlatformLogTable } from "@/platform/components/platform-log-table";
import { PlatformPager } from "@/platform/components/platform-pager";
import { listPlatformLog, PLATFORM_LOG_KINDS, platformLogPeople } from "@/platform/platform-log";
import { requirePlatformStaff } from "@/platform/request-context";

type Props = { searchParams: Promise<Record<string, string | undefined>> };

export const metadata: Metadata = { title: "Platform log" };

const PAGE_SIZE = 50;

/** Every change made in the Platform admin, newest first, filtered by Workspace, Platform staff member and kind. */
export default async function PlatformLogPage({ searchParams }: Props) {
  await requirePlatformStaff();
  const query = await searchParams;
  const db = getDb();
  const filter = {
    workspaceId: isUuid(query.workspace ?? "") ? query.workspace : undefined,
    platformStaffId: isUuid(query.person ?? "") ? query.person : undefined,
    kind: query.kind && query.kind in PLATFORM_LOG_KINDS ? query.kind : undefined,
  };
  const [entries, people, allWorkspaces] = await Promise.all([
    listPlatformLog(db, filter, { page: Number(query.page) || 1, size: PAGE_SIZE }),
    platformLogPeople(db),
    db.select({ id: workspaces.id, name: workspaces.name }).from(workspaces).orderBy(workspaces.name),
  ]);

  return (
    <>
      <PageHeader title="Platform log">Every change made here, who made it and why. Entries can&apos;t be changed and are kept for 6 years.</PageHeader>
      <form method="get" action="/log" role="search" aria-label="Filter the Platform log" className="mb-6 grid gap-4 rounded-lg border bg-card p-4 sm:grid-cols-[repeat(3,minmax(0,1fr))_auto] sm:items-end">
        <SelectField id="log-workspace" name="workspace" label="Workspace" defaultValue={filter.workspaceId ?? ""} options={[{ value: "", label: "All Workspaces" }, ...allWorkspaces.map((w) => ({ value: w.id, label: w.name }))]} />
        <SelectField id="log-person" name="person" label="Platform staff" defaultValue={filter.platformStaffId ?? ""} options={[{ value: "", label: "Everyone" }, ...people.map((p) => ({ value: p.id, label: p.name }))]} />
        <SelectField id="log-kind" name="kind" label="Kind" defaultValue={filter.kind ?? ""} options={[{ value: "", label: "All kinds" }, ...Object.entries(PLATFORM_LOG_KINDS).map(([value, label]) => ({ value, label }))]} />
        <Button type="submit" variant="outline">
          Apply
        </Button>
      </form>
      <PlatformLogTable entries={entries.items} />
      <PlatformPager path="/log" query={{ workspace: filter.workspaceId, person: filter.platformStaffId, kind: filter.kind }} paged={entries} noun={["entry", "entries"]} />
    </>
  );
}
