import type { Metadata } from "next";
import { ListPager } from "@/admin/components/list-pager";
import { PageHeader } from "@/admin/components/page-header";
import { pageRequestFor } from "@/admin/list-page-sizes";
import { requireOwner } from "@/admin/request-context";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/admin/ui/table";
import { formatSiteDateTime } from "@/content/dates";
import { getDb } from "@/db/client";
import { listOwnerPlatformLog } from "@/platform/platform-log";

type Props = { params: Promise<{ workspace: string }>; searchParams: Promise<Record<string, string | undefined>> };

export const metadata: Metadata = { title: "Changes by Band CMS" };

/** What Band CMS's own people have changed in this Workspace, from the Platform log, in plain words. Workspace owners only. */
export default async function BandCmsChangesPage({ params, searchParams }: Props) {
  const { workspace: slug } = await params;
  const query = await searchParams;
  const { workspace, staff } = await requireOwner(slug);
  const db = getDb();
  const entries = await listOwnerPlatformLog(db, workspace.id, await pageRequestFor(db, staff.id, "band-cms-changes", query));

  return (
    <>
      <PageHeader title="Changes by Band CMS">Everything the Band CMS team changes in your Workspace is listed here, with the reason given.</PageHeader>
      <Table>
        <TableHeader>
          <TableRow>
            <TableHead scope="col">When</TableHead>
            <TableHead scope="col">What changed</TableHead>
            <TableHead scope="col">Reason</TableHead>
          </TableRow>
        </TableHeader>
        <TableBody>
          {entries.items.map((entry) => (
            <TableRow key={entry.id}>
              <TableCell className="whitespace-nowrap">
                <time dateTime={entry.at.toISOString()}>{formatSiteDateTime(entry.at)}</time>
              </TableCell>
              <TableCell className="whitespace-normal">{entry.ownerSummary}</TableCell>
              <TableCell className="whitespace-normal">{entry.reason ?? ""}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
      <ListPager workspace={slug} path="/band-cms-changes" list="band-cms-changes" paged={entries} noun={["change", "changes"]} />
    </>
  );
}
