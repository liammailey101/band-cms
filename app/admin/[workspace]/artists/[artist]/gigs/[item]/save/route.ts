import { contentItemAction } from "@/admin/content-routes";
import { gigInput } from "@/admin/gig-form";
import { saveGigDraft } from "@/content/gigs";
import { getDb } from "@/db/client";

/** Save the Gig form to its Draft. */
export const POST = contentItemAction("gigs", "saved", ({ signedIn, artistId, itemId, field }) =>
  saveGigDraft(getDb(), signedIn.staff, artistId, itemId, gigInput(field)),
);
