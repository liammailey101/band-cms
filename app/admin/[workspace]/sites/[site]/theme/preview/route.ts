import { siteAddress } from "@/admin/paths";
import { adminOrigin } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { siteForDesign } from "@/page-builder/page-builder";
import { platformDomain } from "@/routing/platform-domain";
import { PREVIEW_PREFIX } from "@/sites/current-site";
import { themeAction } from "@/themes/theme-routes";
import { createThemePreviewLink } from "@/themes/themes";

/** Open the Site's home Page with unpublished Theme changes, by a private preview link. */
export const POST = themeAction("previewed", async ({ signedIn, siteId, request }) => {
  const token = await createThemePreviewLink(getDb(), signedIn.staff, siteId);
  const site = await siteForDesign(getDb(), signedIn.staff, siteId);
  return `${siteAddress(adminOrigin(request.headers), site.subdomain, platformDomain())}${PREVIEW_PREFIX}/${token}`;
});
