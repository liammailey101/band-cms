import { handleStaffForm } from "@/admin/request-context";
import { socialDeps, socialPostInput } from "@/admin/social-on-publish";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { isPostableType } from "@/social/compose";
import { sendSocialPost } from "@/social/posts";
import { requestOrigin } from "@/routing/http";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Post again (`?type=<Content type>&item=<id>`): send a live item to the networks ticked, now or at the time given. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const query = new URL(request.url).searchParams;
  const type = query.get("type") ?? "";
  const item = query.get("item") ?? "";
  const screen = `/artists/${encodeURIComponent(artist)}/social/post?type=${encodeURIComponent(type)}&item=${encodeURIComponent(item)}`;
  return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
    if (!isPostableType(type)) throw new WorkspaceError("social-item-not-live");
    const result = await sendSocialPost(getDb(), signedIn.staff, artist, socialPostInput(form, type, item, requestOrigin(request.headers)), socialDeps());
    return `/artists/${encodeURIComponent(artist)}/social?posted=${result.scheduled ? "scheduled" : result.failed.length ? "failed" : "sent"}#social-log`;
  });
}
