import { getDb } from "@/db/client";
import { themeAction } from "@/themes/theme-routes";
import { restoreThemeVersion } from "@/themes/themes";

/** Save an earlier Theme version again as the newest. */
export const POST = themeAction(async ({ signedIn, siteId, version }) => {
  await restoreThemeVersion(getDb(), signedIn.staff, siteId, version);
  return "restored";
});
