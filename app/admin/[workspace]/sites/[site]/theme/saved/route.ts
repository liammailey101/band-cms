import { getDb } from "@/db/client";
import { saveThemeToWorkspace } from "@/themes/saved-themes";
import { themeAction } from "@/themes/theme-routes";

/** Save the Site's Theme to the Workspace as a Saved theme, or replace one of the same name. */
export const POST = themeAction(
  async ({ signedIn, siteId, form }) => ((await saveThemeToWorkspace(getDb(), signedIn.staff, siteId, form)).replaced ? "saved-theme-replaced" : "saved-theme-saved"),
  { errorAnchor: "saved-themes" },
);
