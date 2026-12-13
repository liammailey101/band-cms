import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { cancelScheduledSocialPost } from "@/social/posts";

type Context = { params: Promise<{ workspace: string; artist: string; post: string }> };

/** Cancel a scheduled Social post before it goes. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, post } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/social/posts/${encodeURIComponent(post)}`;
  return handleStaffForm(request, workspace, screen, async (signedIn) => {
    await cancelScheduledSocialPost(getDb(), signedIn.staff, artist, post);
    return `/artists/${encodeURIComponent(artist)}/social?cancelled=1#social-log`;
  });
}
