import { getDb } from "@/db/client";
import { deleteSavedTheme } from "@/themes/saved-themes";
import { themeAction } from "@/themes/theme-routes";

/** Delete a Saved theme. Sites started from it keep their Theme. */
export const POST = themeAction(
  async ({ signedIn, siteId, savedThemeId }) => {
    await deleteSavedTheme(getDb(), signedIn.staff, siteId, savedThemeId);
    return "saved-theme-deleted";
  },
  { errorAnchor: "saved-themes" },
);
