import { getDb } from "@/db/client";
import { exportClosedArtistAs } from "@/platform/closed-workspaces";
import { handlePlatformDownload } from "@/platform/request-context";

type Context = { params: Promise<{ id: string; artistId: string }> };

/** Download one Artist's full export from a Closed Workspace, for its customer. Platform owners only; logged. */
export async function POST(request: Request, { params }: Context) {
  const { id, artistId } = await params;
  return handlePlatformDownload(request, `/workspaces/${id}?form=closing#closing`, async (actor) => {
    const exported = await exportClosedArtistAs(getDb(), actor, { workspaceId: id, artistId });
    return { filename: exported.filename, contentType: "application/zip", body: exported.stream };
  });
}
