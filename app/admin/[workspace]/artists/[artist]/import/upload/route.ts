import { handleStaffForm } from "@/admin/request-context";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { MAX_IMPORT_BYTES, uploadImport } from "@/imports/content-imports";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Read an uploaded spreadsheet and go on to matching its columns. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/import`;
  return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
    const file = form.get("file");
    if (!(file instanceof File) || file.size === 0) throw new WorkspaceError("import-file-missing", "file");
    if (file.size > MAX_IMPORT_BYTES) throw new WorkspaceError("import-file-too-large", "file");
    const { id } = await uploadImport(getDb(), signedIn.staff, artist, {
      contentType: String(form.get("contentType") ?? ""),
      fileName: file.name,
      bytes: Buffer.from(await file.arrayBuffer()),
    });
    return `${screen}/${id}`;
  });
}
