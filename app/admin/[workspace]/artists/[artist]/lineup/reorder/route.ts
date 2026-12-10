import { handleStaffForm } from "@/admin/request-context";
import { reorderLineup } from "@/content/lineup";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Save the line-up's order as posted. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const list = `/artists/${encodeURIComponent(artist)}/lineup`;
  return handleStaffForm(request, workspace, list, async (signedIn, form) => {
    const order = form.getAll("memberOrder").map((value) => (typeof value === "string" ? value : ""));
    await reorderLineup(getDb(), signedIn.staff, artist, order);
    return `${list}?reordered=1`;
  });
}
