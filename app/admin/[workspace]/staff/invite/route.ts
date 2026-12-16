import { adminOrigin, field, handleOwnerForm } from "@/admin/request-context";
import { inviteStaff, roleChangesFromForm } from "@/admin/staff";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";

type Context = { params: Promise<{ workspace: string }> };

/** Invite a person into the Workspace with their roles; they get an emailed link. */
export async function POST(request: Request, { params }: Context) {
  const { workspace } = await params;
  return handleOwnerForm(request, workspace, "/staff/new", async (owner, form) => {
    await inviteStaff(getDb(), devMailer(), {
      workspace: owner.workspace,
      invitedBy: owner.staff,
      email: field(form, "email"),
      name: field(form, "name"),
      roles: roleChangesFromForm(form),
      adminOrigin: adminOrigin(request.headers),
    });
    return "/staff?invited=1";
  });
}
