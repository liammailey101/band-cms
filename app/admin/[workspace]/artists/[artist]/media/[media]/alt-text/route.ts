import { field, handleStaffJson } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { findMedia, needsAltText, updateMedia } from "@/media/media";

type Context = { params: Promise<{ workspace: string; artist: string; media: string }> };

/** Set an image's alt text from the media browser, keeping everything else about it. Answers `{ altText, needsAltText }`, or the refusal in JSON. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, media } = await params;
  return handleStaffJson(request, workspace, async (signedIn, form) => {
    const db = getDb();
    const item = await findMedia(db, signedIn.staff, artist, media);
    await updateMedia(db, signedIn.staff, artist, media, { title: item.title, altText: field(form, "altText"), decorative: item.decorative });
    const saved = await findMedia(db, signedIn.staff, artist, media);
    return { altText: saved.altText, needsAltText: needsAltText(saved) };
  });
}
