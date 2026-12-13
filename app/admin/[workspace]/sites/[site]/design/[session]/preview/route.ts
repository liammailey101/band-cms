import { siteAddress } from "@/admin/paths";
import { adminOrigin, handleStaffForm } from "@/admin/request-context";
import { createDesignPreviewLink } from "@/ai/design-sessions";
import { getDb } from "@/db/client";
import { platformDomain } from "@/routing/platform-domain";
import { DESIGN_PREVIEW_PREFIX } from "@/sites/resolve-path";

type Context = { params: Promise<{ workspace: string; site: string; session: string }> };

/** Open a Design session's design on the Site's own address, by a private preview link. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site, session } = await params;
  return handleStaffForm(request, workspace, `/sites/${encodeURIComponent(site)}/design`, async (signedIn) => {
    const { token, subdomain } = await createDesignPreviewLink(getDb(), signedIn.staff, site, session);
    return `${siteAddress(adminOrigin(request.headers), subdomain, platformDomain())}${DESIGN_PREVIEW_PREFIX}/${token}`;
  });
}
