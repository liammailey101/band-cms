import { renameArtist } from "@/admin/artists";
import { field, handleOwnerForm } from "@/admin/request-context";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  return handleOwnerForm(request, workspace, `/artists/${artist}`, async (owner, form) => {
    await renameArtist(getDb(), owner.workspace.id, artist, { name: field(form, "name") });
    return `/artists/${artist}`;
  });
}
