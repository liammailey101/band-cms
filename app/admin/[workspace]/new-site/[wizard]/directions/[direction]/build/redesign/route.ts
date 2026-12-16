import { adminOrigin, field, handleStaffForm } from "@/admin/request-context";
import { WorkspaceError } from "@/admin/workspace-error";
import { designCheckRun } from "@/ai/design-checks";
import { getDb } from "@/db/client";
import { buildRedesign } from "@/wizard/redesign";

type Context = { params: Promise<{ workspace: string; wizard: string; direction: string }> };

/** Checking the redesigned Site for accessibility can take a minute. */
export const maxDuration = 300;

/**
 * Build a redesign's direction on its Site (#301), then check it for
 * accessibility; its Refine with AI screen follows, where the Drafts and the
 * new look are refined and published.
 */
export async function POST(request: Request, { params }: Context) {
  const { workspace, wizard, direction } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/directions/${direction}/build`, async ({ staff }, form) => {
    const built = await buildRedesign(getDb(), staff, wizard, direction, { replacing: field(form, "replaceDrafts") === "yes" ? form.getAll("replacing").map(String) : null, check: designCheckRun(adminOrigin(request.headers)) });
    if ("draftsInTheWay" in built) throw new WorkspaceError("redesign-drafts-in-the-way", "replaceDrafts");
    return `/sites/${built.siteId}/design/${built.sessionId}?built=redesign`;
  });
}
