import { field, handleStaffForm } from "@/admin/request-context";
import { createNewsPost } from "@/content/news";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Start a News post from its title, then open it to write. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const list = `/artists/${encodeURIComponent(artist)}/news`;
  return handleStaffForm(request, workspace, `${list}/new`, async (signedIn, form) => {
    const post = await createNewsPost(getDb(), signedIn.staff, artist, { title: field(form, "title") });
    return `${list}/${post.id}`;
  });
}
