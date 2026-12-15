import { adminOrigin, field, handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { giveSupportAccess } from "@/platform/support-access";
import { sendHelpRequest } from "@/support/help";

type Context = { params: Promise<{ workspace: string }> };

/** Send a Get help request to support, from any signed-in Staff member; an owner may give Support access with it. */
export async function POST(request: Request, { params }: Context) {
  const { workspace } = await params;
  return handleStaffForm(request, workspace, "/help", async (signedIn, form) => {
    const { workspace: ws, staff } = signedIn;
    const page = field(form, "page");
    const { priority } = await sendHelpRequest(getDb(), devMailer(), {
      workspace: ws,
      staff,
      siteId: field(form, "site"),
      page,
      message: field(form, "message"),
      adminOrigin: adminOrigin(request.headers),
    });
    // The tick box owners see (ADR 0013): Support access for 7 days, so support can View as.
    const givesAccess = staff.isOwner && field(form, "supportAccess") === "yes";
    if (givesAccess) await giveSupportAccess(getDb(), signedIn);
    return `/help?from=${encodeURIComponent(page)}&sent=${priority ? "priority" : "standard"}${givesAccess ? "&access=given" : ""}`;
  });
}
