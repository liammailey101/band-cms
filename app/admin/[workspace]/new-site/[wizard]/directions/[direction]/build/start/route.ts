import { adminOrigin, field, handleOwnerForm } from "@/admin/request-context";
import { designCheckRun } from "@/ai/design-checks";
import { getDb } from "@/db/client";
import { buildWizardDirection } from "@/wizard/wizard-build";

type Context = { params: Promise<{ workspace: string; wizard: string; direction: string }> };

/** Checking the built Site for accessibility can take a minute. */
export const maxDuration = 300;

/**
 * An owner builds a Design direction into a new Site (#296), then it is
 * checked for accessibility; its Refine with AI screen follows,
 * with the check's result, where its Drafts are refined and published.
 */
export async function POST(request: Request, { params }: Context) {
  const { workspace, wizard, direction } = await params;
  return handleOwnerForm(request, workspace, `/new-site/${wizard}/directions/${direction}/build`, async ({ staff }, form) => {
    const built = await buildWizardDirection(getDb(), staff, wizard, direction, { name: field(form, "name"), subdomain: field(form, "subdomain") }, { check: designCheckRun(adminOrigin(request.headers)) });
    return `/sites/${built.siteId}/design/${built.sessionId}?built=new`;
  });
}
