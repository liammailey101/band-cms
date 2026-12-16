import { requireCheckAfterHandEdit } from "@/ai/design-check-gate";
import { getDb } from "@/db/client";
import { applySavedTheme } from "@/themes/saved-themes";
import { themeAction } from "@/themes/theme-routes";

/** Copy a Saved look into the Site as a new, unpublished version; like a hand edit, it is checked before it is published. */
export const POST = themeAction(async ({ signedIn, siteId, savedThemeId }) => {
  const db = getDb();
  if ((await applySavedTheme(db, signedIn.staff, siteId, savedThemeId)) === null) return "unchanged";
  await requireCheckAfterHandEdit(db, siteId);
  return "saved-theme-applied";
});
