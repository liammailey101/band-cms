import { getDb } from "@/db/client";
import { field, handlePlatformForm } from "@/platform/request-context";
import { setHelpStatusAs } from "@/support/help-inbox";

type Context = { params: Promise<{ id: string }> };

/** Close a help request without replying, or open it again. Both Platform roles. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return handlePlatformForm(request, `/help-requests/${id}`, async (actor, form) => {
    const status = field(form, "status") === "new" ? "new" : "closed";
    await setHelpStatusAs(getDb(), actor, { requestId: id, status });
    return `/help-requests/${id}?status=${status}`;
  });
}
