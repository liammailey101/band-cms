import { tagInputFrom } from "@/admin/media-tag-form";
import { field, handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { updateMedia } from "@/media/media";

type Context = { params: Promise<{ workspace: string; artist: string; media: string }> };

/** Rename a media item, set an image's alt text or decorative mark, and its tags. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, media } = await params;
  const item = `/artists/${encodeURIComponent(artist)}/media/${encodeURIComponent(media)}`;
  // From the library's side panel, `back` holds the library's settings (`?q=…&item=…`): come back there, refused or not.
  const sent = await request.clone().formData().catch(() => new FormData());
  const back = /^\?[^\s#\\]*$/.test(field(sent, "back")) ? `/artists/${encodeURIComponent(artist)}/media${field(sent, "back")}` : null;
  return handleStaffForm(request, workspace, back ?? item, async (signedIn, form) => {
    await updateMedia(getDb(), signedIn.staff, artist, media, {
      title: field(form, "title"),
      altText: field(form, "altText"),
      decorative: field(form, "decorative") === "on",
      caption: field(form, "caption"),
      credit: field(form, "credit"),
      tags: tagInputFrom(form),
    });
    return back ? `${back}&saved=1` : `${item}?saved=1`;
  });
}
