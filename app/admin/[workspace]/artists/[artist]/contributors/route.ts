import { setContributorSettings } from "@/admin/artists";
import { handleOwnerForm } from "@/admin/request-context";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Turn Artist contributors on or off for an Artist, and whether their Drafts need Approval. Owners only. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const artistPath = `/artists/${encodeURIComponent(artist)}`;
  return handleOwnerForm(request, workspace, artistPath, async (owner, form) => {
    await setContributorSettings(getDb(), owner.workspace.id, artist, { enabled: form.get("enabled") === "on", approval: form.get("approval") === "on" });
    return `${artistPath}?contributors=saved`;
  });
}
