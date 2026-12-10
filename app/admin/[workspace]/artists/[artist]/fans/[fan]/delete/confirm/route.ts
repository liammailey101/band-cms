import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { deleteFan } from "@/fans/fan-data";

type Context = { params: Promise<{ workspace: string; artist: string; fan: string }> };

/** Delete a Fan and their personal data, once the delete screen has confirmed it. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, fan } = await params;
  const list = `/artists/${encodeURIComponent(artist)}/fans`;
  return handleStaffForm(request, workspace, `${list}/${encodeURIComponent(fan)}`, async (signedIn) => {
    const deleted = await deleteFan(getDb(), signedIn.staff, artist, fan);
    return `${list}?deleted=${deleted.memberNumber}`;
  });
}
