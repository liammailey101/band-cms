import { getDb } from "@/db/client";
import { startLookPreview } from "@/ai/look-check";
import { themeAction } from "@/themes/theme-routes";

/** Show the Site's current look on the Look screen: sets up the private preview it is drawn from, once per Site. */
export const POST = themeAction(async ({ signedIn, siteId }) => {
  await startLookPreview(getDb(), signedIn.staff, siteId);
  return "preview";
});
