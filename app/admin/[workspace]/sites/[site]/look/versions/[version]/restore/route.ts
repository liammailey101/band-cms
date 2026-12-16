import { requireCheckAfterHandEdit } from "@/ai/design-check-gate";
import { getDb } from "@/db/client";
import { themeAction } from "@/themes/theme-routes";
import { restoreThemeVersion } from "@/themes/themes";

/** Save an earlier version of the look again as the newest; like a hand edit, it is checked before it is published. */
export const POST = themeAction(async ({ signedIn, siteId, version }) => {
  await restoreThemeVersion(getDb(), signedIn.staff, siteId, version);
  await requireCheckAfterHandEdit(getDb(), siteId);
  return "restored";
});
