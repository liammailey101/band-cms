import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { chooseColumns } from "@/imports/content-imports";

type Context = { params: Promise<{ workspace: string; artist: string; import: string }> };

/** Save the matched columns and go on to checking the rows. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, import: importId } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/import/${encodeURIComponent(importId)}`;
  return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
    await chooseColumns(getDb(), signedIn.staff, artist, importId, form);
    return `${screen}/check`;
  });
}
