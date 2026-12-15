import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { withdrawSupportAccess } from "@/platform/support-access";

type Context = { params: Promise<{ workspace: string }> };

/** Withdraw Band CMS Support access at once (ADR 0013): any View as that relied on it ends. Workspace owners only. */
export async function POST(request: Request, { params }: Context) {
  const { workspace } = await params;
  return handleStaffForm(
    request,
    workspace,
    "/help",
    async (owner) => {
      await withdrawSupportAccess(getDb(), owner);
      return "/help?access=withdrawn#support-access";
    },
    { ownerOnly: true },
  );
}
