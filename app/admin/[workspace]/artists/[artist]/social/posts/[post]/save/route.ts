import { field, handleStaffForm } from "@/admin/request-context";
import { socialTextField } from "@/admin/social-fields";
import { WorkspaceError } from "@/admin/workspace-error";
import { parseSiteDateTime } from "@/content/dates";
import { getDb } from "@/db/client";
import { SOCIAL_NETWORK_ORDER, changeScheduledSocialPost } from "@/social/posts";

type Context = { params: Promise<{ workspace: string; artist: string; post: string }> };

/** Change a scheduled Social post's time and texts. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, post } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/social/posts/${encodeURIComponent(post)}`;
  return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
    const sendAt = parseSiteDateTime(field(form, "sendAt"));
    if (!sendAt) throw new WorkspaceError("social-send-at-past", "sendAt");
    const texts = Object.fromEntries(SOCIAL_NETWORK_ORDER.filter((n) => form.has(socialTextField(n))).map((n) => [n, field(form, socialTextField(n))]));
    await changeScheduledSocialPost(getDb(), signedIn.staff, artist, post, { sendAt, texts });
    return `/artists/${encodeURIComponent(artist)}/social?changed=1#social-log`;
  });
}
