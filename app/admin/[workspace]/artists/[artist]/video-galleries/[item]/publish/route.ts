import { contentItemAction } from "@/admin/content-routes";
import { postOnPublish } from "@/admin/social-on-publish";
import { videoGalleryInput } from "@/admin/video-gallery-form";
import { publishVideoGallery, saveVideoGalleryDraft } from "@/content/video-galleries";
import { getDb } from "@/db/client";

/** Save the Video gallery form, then publish it on every Site of the Artist. */
export const POST = contentItemAction("video-galleries", "published", async (input) => {
  const { signedIn, artistId, itemId, form } = input;
  await saveVideoGalleryDraft(getDb(), signedIn.staff, artistId, itemId, videoGalleryInput(form));
  await publishVideoGallery(getDb(), signedIn.staff, artistId, itemId);
  return postOnPublish(input, "video-gallery");
});
