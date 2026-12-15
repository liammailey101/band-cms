import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { field, handlePlatformForm, platformOrigin } from "@/platform/request-context";
import { adminOriginBeside, createWorkspaceAndInvite } from "@/platform/workspace-invitations";

/** Create a Workspace and invite its first owner. Platform owners only. */
export async function POST(request: Request) {
  return handlePlatformForm(
    request,
    "/workspaces/new",
    async (actor, form) => {
      const workspace = await createWorkspaceAndInvite(getDb(), devMailer(), actor, {
        name: field(form, "name"),
        slug: field(form, "slug"),
        ownerName: field(form, "ownerName"),
        ownerEmail: field(form, "ownerEmail"),
        adminOrigin: adminOriginBeside(platformOrigin(request.headers)),
      });
      return `/workspaces/${workspace.id}?created=1`;
    },
    { ownerOnly: true },
  );
}
