import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { runImport } from "@/imports/content-imports";

/** A 1,000-row archive takes some seconds; allow up to five minutes where the host limits how long a request runs. */
export const maxDuration = 300;

type Context = { params: Promise<{ workspace: string; artist: string; import: string }> };

/** Import the checked rows, then show how it went. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, import: importId } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/import/${encodeURIComponent(importId)}`;
  return handleStaffForm(request, workspace, `${screen}/check`, async (signedIn) => {
    await runImport(getDb(), signedIn.staff, artist, importId);
    return screen;
  });
}
