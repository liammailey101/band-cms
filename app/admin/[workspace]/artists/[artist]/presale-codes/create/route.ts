import { presaleInput } from "@/admin/artist-forms";
import { handleStaffForm } from "@/admin/request-context";
import { addPresaleCode } from "@/fans/presale-codes";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Add a presale code. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const list = `/artists/${encodeURIComponent(artist)}/presale-codes`;
  return handleStaffForm(request, workspace, `${list}/new`, async (signedIn, form) => {
    const presale = await addPresaleCode(getDb(), signedIn.staff, artist, presaleInput(form));
    return `${list}/${presale.id}?added=1`;
  });
}
