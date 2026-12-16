import { adminOrigin, adminPath, handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { askOwnersToBuild } from "@/wizard/wizard-build";

type Context = { params: Promise<{ workspace: string; wizard: string; direction: string }> };

/** A Designer asks the Workspace's owners to build a direction (#296): each is emailed a link to the Design directions, to look at them and build one. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, wizard, direction } = await params;
  const directions = `/new-site/${wizard}/directions`;
  return handleStaffForm(request, workspace, directions, async ({ staff }) => {
    const link = `${adminOrigin(request.headers)}${adminPath(workspace, directions)}`;
    const owners = await askOwnersToBuild(getDb(), devMailer(), staff, wizard, direction, { link });
    return `${directions}?asked=${owners}`;
  });
}
