import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { chooseMailingList } from "@/mailing/mailing-lists";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Pick which list of the connected account sign-ups go to. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/mailing-list`;
  return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
    await chooseMailingList(getDb(), signedIn.staff, artist, String(form.get("listId") ?? ""));
    return `${screen}?saved=1`;
  });
}
