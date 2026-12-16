import { createArtist } from "@/admin/artists";
import { field, handleOwnerForm } from "@/admin/request-context";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string }> };

/** Add an Artist to the Workspace, then open it. */
export async function POST(request: Request, { params }: Context) {
  const { workspace } = await params;
  return handleOwnerForm(request, workspace, "/artists/new", async (owner, form) => {
    const artist = await createArtist(getDb(), owner.workspace.id, { name: field(form, "name") });
    return `/artists/${artist.id}`;
  });
}
