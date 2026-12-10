import { getDb } from "@/db/client";
import { themeAction } from "@/themes/theme-routes";
import { restoreThemeVersion } from "@/themes/themes";

/** Save an earlier Theme version again as the newest. */
export const POST = themeAction("restored", async ({ signedIn, siteId, version }) => {
  await restoreThemeVersion(getDb(), signedIn.staff, siteId, /^\d+$/.test(version) ? Number(version) : NaN);
});
