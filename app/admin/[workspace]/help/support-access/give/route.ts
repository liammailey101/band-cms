import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { giveSupportAccess } from "@/platform/support-access";

type Context = { params: Promise<{ workspace: string }> };

/** Give Band CMS Support access for 7 days (ADR 0013). Workspace owners only. */
export async function POST(request: Request, { params }: Context) {
  const { workspace } = await params;
  return handleStaffForm(
    request,
    workspace,
    "/help",
    async (owner) => {
      await giveSupportAccess(getDb(), owner);
      return "/help?access=given#support-access";
    },
    { ownerOnly: true },
  );
}
