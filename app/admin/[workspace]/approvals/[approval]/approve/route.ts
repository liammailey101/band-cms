import { handleStaffForm } from "@/admin/request-context";
import { socialDeps } from "@/admin/social-on-publish";
import { approve } from "@/content/approvals";
import { getDb } from "@/db/client";
import { log } from "@/observability/log";
import { requestOrigin } from "@/routing/http";
import { sendRequestedSocialPost, socialRequestOfApproval } from "@/social/requests";

type Context = { params: Promise<{ workspace: string; approval: string }> };

/**
 * Approve a contributor's Draft: it goes live on every Site of the Artist,
 * and the Social post they set up with it goes (or is scheduled). The item is
 * live whatever happens to the post; the notice says how it went.
 */
export async function POST(request: Request, { params }: Context) {
  const { workspace, approval } = await params;
  return handleStaffForm(request, workspace, "/approvals", async (signedIn) => {
    const db = getDb();
    const socialRequest = await socialRequestOfApproval(db, approval);
    await approve(db, signedIn.staff, approval);
    if (!socialRequest) return "/approvals?approved=1";
    const outcome = await sendRequestedSocialPost(db, signedIn.staff, socialRequest, requestOrigin(request.headers), socialDeps()).catch((error: unknown) => {
      log.error("social.request_failed", { artistId: socialRequest.artistId, contentType: socialRequest.contentType, itemId: socialRequest.itemId, error });
      return null;
    });
    const social = !outcome || "refused" in outcome ? "not-sent" : outcome.sent.failed.length ? "failed" : outcome.sent.scheduled ? "scheduled" : "sent";
    return `/approvals?approved=1&social=${social}`;
  });
}
