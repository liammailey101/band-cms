import { handleStaffForm } from "@/admin/request-context";
import { approve } from "@/content/approvals";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; approval: string }> };

/** Approve a contributor's Draft: it goes live on every Site of the Artist. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, approval } = await params;
  return handleStaffForm(request, workspace, "/approvals", async (signedIn) => {
    await approve(getDb(), signedIn.staff, approval);
    return "/approvals?approved=1";
  });
}
