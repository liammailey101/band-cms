import { field, handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { chooseMetaPage } from "@/social/accounts";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Staff picked the Artist's Facebook Page (and with it its Instagram account). */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/social`;
  return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
    const state = field(form, "state");
    try {
      const { instagram } = await chooseMetaPage(getDb(), signedIn.staff, artist, { state, pageId: field(form, "page") });
      return `${screen}?connected=${instagram ? "both" : "facebook"}`;
    } catch (error) {
      // Back to the list of Pages, still to pick from.
      if (error instanceof Error && "code" in error && error.code === "social-page-missing") return `${screen}?pick=${encodeURIComponent(state)}&error=social-page-missing&field=page`;
      throw error;
    }
  });
}
