import { pressInput } from "@/admin/artist-forms";
import { handleStaffForm } from "@/admin/request-context";
import { addPressQuote } from "@/content/press";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Add a press quote. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const list = `/artists/${encodeURIComponent(artist)}/press`;
  return handleStaffForm(request, workspace, `${list}/new`, async (signedIn, form) => {
    const quote = await addPressQuote(getDb(), signedIn.staff, artist, pressInput(form));
    return `${list}/${quote.id}?added=1`;
  });
}
