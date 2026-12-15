import { Table, TableBody, TableCaption, TableCell, TableHead, TableHeader, TableRow } from "../../admin/ui/table";
import { formatSiteDateTime } from "../../content/dates";
import type { platformLog } from "../../db/schema";

type Entry = typeof platformLog.$inferSelect;

/** Platform log entries, newest first: when, who, what (and which Workspace, unless the table is about one) and why. */
export function PlatformLogTable({ entries, showWorkspace = true }: { entries: Entry[]; showWorkspace?: boolean }) {
  if (entries.length === 0) return <p>No changes yet.</p>;
  return (
    <Table>
      <TableCaption className="sr-only">Platform log</TableCaption>
      <TableHeader>
        <TableRow>
          <TableHead scope="col">When</TableHead>
          <TableHead scope="col">Who</TableHead>
          {showWorkspace ? <TableHead scope="col">Workspace</TableHead> : null}
          <TableHead scope="col">What changed</TableHead>
          <TableHead scope="col">Reason</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {entries.map((entry) => (
          <TableRow key={entry.id}>
            <TableCell className="whitespace-nowrap">
              <time dateTime={entry.at.toISOString()}>{formatSiteDateTime(entry.at)}</time>
            </TableCell>
            <TableCell>{entry.actorName}</TableCell>
            {showWorkspace ? <TableCell>{entry.workspaceName ?? ""}</TableCell> : null}
            <TableCell className="whitespace-normal">{entry.summary}</TableCell>
            <TableCell className="whitespace-normal">{entry.reason ?? ""}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}
