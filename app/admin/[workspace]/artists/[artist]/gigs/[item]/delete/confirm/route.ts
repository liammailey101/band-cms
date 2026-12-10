import { contentItemAction } from "@/admin/content-routes";
import { deleteGig } from "@/content/gigs";
import { getDb } from "@/db/client";

/** Delete the Gig for good, once the delete screen has confirmed it. */
export const POST = contentItemAction("gigs", "deleted", async ({ signedIn, artistId, itemId }) => {
  await deleteGig(getDb(), signedIn.staff, artistId, itemId);
  return `/artists/${encodeURIComponent(artistId)}/gigs?deleted=1`;
});
