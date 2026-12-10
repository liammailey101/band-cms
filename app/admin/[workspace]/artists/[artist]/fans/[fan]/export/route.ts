import { handleStaffDownload } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { exportFanData } from "@/fans/fan-data";

type Context = { params: Promise<{ workspace: string; artist: string; fan: string }> };

/** Download everything held about one Fan, as JSON to send them. Recorded as a Fan data request. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, fan } = await params;
  return handleStaffDownload(request, workspace, `/artists/${encodeURIComponent(artist)}/fans/${encodeURIComponent(fan)}`, async (signedIn) => {
    const exported = await exportFanData(getDb(), signedIn.staff, artist, fan);
    return { filename: `fan-${exported.fan.memberNumber}-data.json`, contentType: "application/json; charset=utf-8", body: exported.json };
  });
}
