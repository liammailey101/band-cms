import { handleStaffForm } from "@/admin/request-context";
import { deletePresaleCode } from "@/fans/presale-codes";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string; code: string }> };

/** Delete a presale code, once the delete screen has confirmed it. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, code } = await params;
  const list = `/artists/${encodeURIComponent(artist)}/presale-codes`;
  return handleStaffForm(request, workspace, `${list}/${encodeURIComponent(code)}`, async (signedIn) => {
    await deletePresaleCode(getDb(), signedIn.staff, artist, code);
    return `${list}?deleted=1`;
  });
}
