import { requireCheckAfterHandEdit } from "@/ai/design-check-gate";
import { getDb } from "@/db/client";
import { themeAction } from "@/themes/theme-routes";
import { saveCustomCss } from "@/themes/themes";

/**
 * Save CSS edited by hand on the Look screen's Advanced page as a new Theme
 * version (or say nothing changed). Publishing it then waits for the Design check (#298).
 */
export const POST = themeAction(
  async ({ signedIn, siteId, form }) => {
    const db = getDb();
    if ((await saveCustomCss(db, signedIn.staff, siteId, form)) === null) return "unchanged";
    await requireCheckAfterHandEdit(db, siteId);
    return "saved";
  },
  { errorPath: "/css" },
);
