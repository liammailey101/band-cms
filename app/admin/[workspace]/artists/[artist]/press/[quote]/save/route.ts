import { pressInput } from "@/admin/artist-forms";
import { handleStaffForm } from "@/admin/request-context";
import { updatePressQuote } from "@/content/press";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string; quote: string }> };

/** Save a press quote, live on every Site. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, quote } = await params;
  const quotePath = `/artists/${encodeURIComponent(artist)}/press/${encodeURIComponent(quote)}`;
  return handleStaffForm(request, workspace, quotePath, async (signedIn, form) => {
    await updatePressQuote(getDb(), signedIn.staff, artist, quote, pressInput(form));
    return `${quotePath}?saved=1`;
  });
}
