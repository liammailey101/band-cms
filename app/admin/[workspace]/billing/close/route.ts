import { closeOwnWorkspace } from "@/billing/closing";
import { stripeGateway } from "@/billing/gateway";
import { adminOrigin, field, handleOwnerForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";

type Context = { params: Promise<{ workspace: string }> };

/** Close the Workspace, its name typed to confirm (#274). Workspace owners only. Afterwards its admin answers only that it is closed. */
export async function POST(request: Request, { params }: Context) {
  const { workspace } = await params;
  return handleOwnerForm(request, workspace, "/billing?close=1", async (owner, form) => {
    await closeOwnWorkspace(getDb(), owner, field(form, "confirmName"), { gateway: stripeGateway(), mailer: devMailer(), adminOrigin: adminOrigin(request.headers) });
    return "/";
  });
}
