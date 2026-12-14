import { adminOrigin, field, handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { sendHelpRequest } from "@/support/help";

type Context = { params: Promise<{ workspace: string }> };

/** Send a Get help request to support, from any signed-in Staff member. */
export async function POST(request: Request, { params }: Context) {
  const { workspace } = await params;
  return handleStaffForm(request, workspace, "/help", async ({ workspace: ws, staff }, form) => {
    const page = field(form, "page");
    const { priority } = await sendHelpRequest(getDb(), devMailer(), {
      workspace: ws,
      staff,
      siteId: field(form, "site"),
      page,
      message: field(form, "message"),
      adminOrigin: adminOrigin(request.headers),
    });
    return `/help?from=${encodeURIComponent(page)}&sent=${priority ? "priority" : "standard"}`;
  });
}
