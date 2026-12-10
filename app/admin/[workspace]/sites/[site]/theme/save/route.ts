import { getDb } from "@/db/client";
import { themeAction } from "@/themes/theme-routes";
import { saveTheme } from "@/themes/themes";

/** Save the Theme form as a new version. */
export const POST = themeAction("saved", async ({ signedIn, siteId, form }) => {
  await saveTheme(getDb(), signedIn.staff, siteId, form);
});
