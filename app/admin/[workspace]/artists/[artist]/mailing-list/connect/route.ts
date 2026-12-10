import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { connectMailingList } from "@/mailing/mailing-lists";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Connect the Artist's Mailchimp or Kit account with its API key; the list is picked next. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/mailing-list`;
  return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
    await connectMailingList(getDb(), signedIn.staff, artist, form);
    return `${screen}?connected=1`;
  });
}
