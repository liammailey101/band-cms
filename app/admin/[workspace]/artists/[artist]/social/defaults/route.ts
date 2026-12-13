import { handleStaffForm } from "@/admin/request-context";
import { SOCIAL_NETWORKS_FIELD } from "@/admin/social-fields";
import { getDb } from "@/db/client";
import { setDefaultNetworks } from "@/social/posts";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Save which of the Artist's Social accounts the publish screen ticks for a new Social post. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/social`;
  return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
    await setDefaultNetworks(getDb(), signedIn.staff, artist, form.getAll(SOCIAL_NETWORKS_FIELD).map(String));
    return `${screen}?defaults=1`;
  });
}
