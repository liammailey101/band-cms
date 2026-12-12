import { requireBulkChoice } from "@/admin/bulk-actions";
import { field, handleStaffDownload } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { exportFanList } from "@/fans/fan-data";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/**
 * Download the Artist's Fan list, with consent records, as CSV: all of it, or from the list's bulk
 * bar (`ticked=yes`) only the ticked Fans. Recorded as a Fan data request.
 */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  return handleStaffDownload(request, workspace, `/artists/${encodeURIComponent(artist)}/fans`, async (signedIn, form) => {
    const ticked = field(form, "ticked") === "yes";
    const fanIds = ticked ? form.getAll("ids").map(String) : undefined;
    if (fanIds) requireBulkChoice(fanIds);
    return {
      filename: `fans-${new Date().toISOString().slice(0, 10)}.csv`,
      contentType: "text/csv; charset=utf-8",
      // A byte order mark, so spreadsheet apps read the file as UTF-8.
      body: "﻿" + (await exportFanList(getDb(), signedIn.staff, artist, { fanIds })),
    };
  });
}
