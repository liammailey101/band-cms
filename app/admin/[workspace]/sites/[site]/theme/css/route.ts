import { getDb } from "@/db/client";
import { themeAction } from "@/themes/theme-routes";
import { saveCustomCss } from "@/themes/themes";

/** Save customer CSS as a new Theme version (or say nothing changed). */
export const POST = themeAction(
  async ({ signedIn, siteId, form }) => ((await saveCustomCss(getDb(), signedIn.staff, siteId, form)) === null ? "unchanged" : "saved"),
  { errorAnchor: "custom-css" },
);
