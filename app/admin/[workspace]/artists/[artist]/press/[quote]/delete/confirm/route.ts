import { handleStaffForm } from "@/admin/request-context";
import { deletePressQuote } from "@/content/press";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string; quote: string }> };

/** Delete a press quote, once the delete screen has confirmed it. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, quote } = await params;
  const list = `/artists/${encodeURIComponent(artist)}/press`;
  return handleStaffForm(request, workspace, `${list}/${encodeURIComponent(quote)}`, async (signedIn) => {
    await deletePressQuote(getDb(), signedIn.staff, artist, quote);
    return `${list}?deleted=1`;
  });
}
