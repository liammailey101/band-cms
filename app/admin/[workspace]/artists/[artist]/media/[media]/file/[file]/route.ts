import { requireStaff } from "@/admin/request-context";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { findMedia, readMediaFile } from "@/media/media";
import { mediaResponse } from "@/media/serve";

type Context = { params: Promise<{ workspace: string; artist: string; media: string; file: string }> };

/** A media file for the admin screens (thumbnails, downloads), for Staff who may use the Artist's media. */
export async function GET(request: Request, { params }: Context) {
  const { workspace, artist, media, file } = await params;
  const { staff } = await requireStaff(workspace);
  const notFound = () => new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
  try {
    await findMedia(getDb(), staff, artist, media);
  } catch (error) {
    if (error instanceof WorkspaceError) return notFound();
    throw error;
  }
  const found = await readMediaFile(getDb(), artist, media, file);
  return found ? mediaResponse(request, found, { cache: "private" }) : notFound();
}
