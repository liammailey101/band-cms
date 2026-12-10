import { presaleInput } from "@/admin/artist-forms";
import { handleStaffForm } from "@/admin/request-context";
import { updatePresaleCode } from "@/fans/presale-codes";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string; code: string }> };

/** Save a presale code: signed-in Fans see it on every Site. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, code } = await params;
  const codePath = `/artists/${encodeURIComponent(artist)}/presale-codes/${encodeURIComponent(code)}`;
  return handleStaffForm(request, workspace, codePath, async (signedIn, form) => {
    await updatePresaleCode(getDb(), signedIn.staff, artist, code, presaleInput(form));
    return `${codePath}?saved=1`;
  });
}
