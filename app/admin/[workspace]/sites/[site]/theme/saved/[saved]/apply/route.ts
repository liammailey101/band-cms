import { getDb } from "@/db/client";
import { applySavedTheme } from "@/themes/saved-themes";
import { themeAction } from "@/themes/theme-routes";

/** Copy a Saved theme into the Site's Theme as a new, unpublished version. */
export const POST = themeAction(
  async ({ signedIn, siteId, savedThemeId }) => ((await applySavedTheme(getDb(), signedIn.staff, siteId, savedThemeId)) === null ? "unchanged" : "saved-theme-applied"),
  { errorAnchor: "saved-themes" },
);
