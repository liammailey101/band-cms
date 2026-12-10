import { exportArtist } from "@/admin/artist-export";
import { handleStaffDownload } from "@/admin/request-context";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Download all of the Artist's Content and media as a .zip archive, streamed as it is written. Workspace owners only. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  return handleStaffDownload(
    request,
    workspace,
    `/artists/${encodeURIComponent(artist)}`,
    async (signedIn) => {
      const exported = await exportArtist(getDb(), signedIn.staff, artist);
      return { filename: exported.filename, contentType: "application/zip", body: exported.stream };
    },
    { ownerOnly: true },
  );
}
