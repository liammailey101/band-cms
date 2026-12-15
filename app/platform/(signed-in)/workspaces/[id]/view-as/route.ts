import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { field, handlePlatformForm, platformOrigin } from "@/platform/request-context";
import { startViewAs } from "@/platform/view-as";
import { adminOriginBeside } from "@/platform/workspace-invitations";

type Context = { params: Promise<{ id: string }> };

/**
 * Start a View as (ADR 0013), then on to the Workspace's admin, read-only.
 * Both Platform roles with the Workspace's Support access; a Platform owner
 * may also go in an emergency without it, with a reason (`emergency=yes`).
 */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return handlePlatformForm(request, `/workspaces/${id}?form=view-as#view-as`, async (actor, form) => {
    const emergency = field(form, "emergency") === "yes";
    return startViewAs(
      getDb(),
      actor,
      { workspaceId: id, ...(emergency ? { emergencyReason: field(form, "reason") } : {}) },
      { mailer: devMailer(), adminOrigin: adminOriginBeside(platformOrigin(request.headers)) },
    );
  });
}
