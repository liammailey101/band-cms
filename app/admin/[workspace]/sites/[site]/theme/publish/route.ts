import { getDb } from "@/db/client";
import { themeAction } from "@/themes/theme-routes";
import { publishTheme } from "@/themes/themes";

/** Make the newest Theme version live. */
export const POST = themeAction("published", async ({ signedIn, siteId }) => {
  await publishTheme(getDb(), signedIn.staff, siteId);
});
