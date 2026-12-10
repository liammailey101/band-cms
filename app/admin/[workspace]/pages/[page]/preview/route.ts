import { siteAddress } from "@/admin/paths";
import { adminOrigin } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { createPreviewLink, editablePage } from "@/page-builder/page-builder";
import { pageAction } from "@/page-builder/page-routes";
import { platformDomain } from "@/routing/platform-domain";
import { PREVIEW_PREFIX } from "@/sites/current-site";

/** Make a private preview link for the Page's Draft and open it on the Site. */
export function POST(request: Request, context: { params: Promise<{ workspace: string; page: string }> }) {
  return pageAction(async ({ signedIn, pageId }) => {
    const token = await createPreviewLink(getDb(), signedIn.staff, pageId);
    const { site } = await editablePage(getDb(), signedIn.staff, pageId);
    return `${siteAddress(adminOrigin(request.headers), site.subdomain, platformDomain())}${PREVIEW_PREFIX}/${token}`;
  })(request, context);
}
