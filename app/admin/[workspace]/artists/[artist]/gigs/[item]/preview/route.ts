import { contentDraftPreview } from "@/admin/content-routes";
import { gigInput } from "@/admin/gig-form";
import { saveGigDraft } from "@/content/gigs";
import { getDb } from "@/db/client";

/** Save the Gig form to its Draft, then open a private preview of it on the Artist's Site. */
export const POST = contentDraftPreview("gigs", "gig", ({ signedIn, artistId, itemId, field }) =>
  saveGigDraft(getDb(), signedIn.staff, artistId, itemId, gigInput(field)),
);
