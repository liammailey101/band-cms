import { createSite } from "@/admin/artists";
import { DEFAULT_WIREFRAMES } from "@/wireframes/wireframes";
import { field, handleOwnerForm } from "@/admin/request-context";
import { syncBillingAfterChange } from "@/billing/billing";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Add a Site to an Artist, built from the default Wireframes in the plain greyscale look; it is live at its free address straight away. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const artistPath = `/artists/${encodeURIComponent(artist)}`;
  // Refusals say which form they are for, as the Artist screen has two with a Name.
  return handleOwnerForm(request, workspace, `${artistPath}?form=site`, async (owner, form) => {
    await createSite(
      getDb(),
      owner.workspace.id,
      artist,
      { name: field(form, "name"), subdomain: field(form, "subdomain") },
      // The New Site wizard will choose the wireframes; until then, every Site added here gets the default ones.
      { createdBy: owner.staff.id, wireframes: DEFAULT_WIREFRAMES },
    );
    await syncBillingAfterChange(getDb(), owner.workspace.id);
    return artistPath;
  });
}
