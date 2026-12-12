import { browseMedia } from "@/admin/media-options";
import { requireStaff } from "@/admin/request-context";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** One page of the Artist's media for the media browser (`type`, `format`, `q`, `tag`, `page`, or `ids` of items just uploaded), as JSON. */
export async function GET(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const { staff } = await requireStaff(workspace);
  const query = Object.fromEntries(new URL(request.url).searchParams);
  try {
    return Response.json(await browseMedia(getDb(), staff, workspace, artist, query), { headers: { "cache-control": "private, no-store" } });
  } catch (error) {
    if (error instanceof WorkspaceError) return Response.json({ error: error.code }, { status: 404 });
    throw error;
  }
}
