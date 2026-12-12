import { field, handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { setFocalPoint } from "@/media/media";

type Context = { params: Promise<{ workspace: string; artist: string; media: string }> };

/** Set the important part of a photo (`x`, `y` as percentages), or put it back in the middle (`reset`). */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist, media } = await params;
  const item = `/artists/${encodeURIComponent(artist)}/media/${encodeURIComponent(media)}`;
  return handleStaffForm(request, workspace, item, async (signedIn, form) => {
    // An empty box is no number at all, not 0.
    const percent = (name: string) => (field(form, name).trim() === "" ? NaN : Number(field(form, name)));
    const point = field(form, "reset") ? null : { x: percent("x"), y: percent("y") };
    await setFocalPoint(getDb(), signedIn.staff, artist, media, point);
    return `${item}?saved=focal`;
  });
}
