import { field } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { themeAction } from "@/themes/theme-routes";
import { publishTheme } from "@/themes/themes";

/** Make live the Theme version the Designer was looking at. */
export const POST = themeAction(async ({ signedIn, siteId, form }) => {
  await publishTheme(getDb(), signedIn.staff, siteId, field(form, "version"));
  return "published";
});
