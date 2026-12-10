import { removeArtist } from "@/admin/artists";
import { handleOwnerForm } from "@/admin/request-context";
import { syncBillingAfterChange } from "@/billing/billing";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Remove an Artist and take its Sites offline, after the confirmation screen. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  return handleOwnerForm(request, workspace, "", async (owner) => {
    await removeArtist(getDb(), owner.workspace.id, artist);
    await syncBillingAfterChange(getDb(), owner.workspace.id);
    return "";
  });
}
