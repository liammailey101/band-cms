import { profileInput } from "@/admin/artist-forms";
import { handleStaffForm } from "@/admin/request-context";
import { saveArtistProfile } from "@/content/artist-profile";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Save the Artist profile, live on every Site of the Artist. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const profile = `/artists/${encodeURIComponent(artist)}/profile`;
  return handleStaffForm(request, workspace, profile, async (signedIn, form) => {
    await saveArtistProfile(getDb(), signedIn.staff, artist, profileInput(form));
    return `${profile}?saved=1`;
  });
}
