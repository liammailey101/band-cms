import { MAX_BULK_ITEMS } from "@/admin/bulk-limits";
import { handleStaffForm } from "@/admin/request-context";
import { tagChoicesFrom } from "@/admin/tag-suggestion-form";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { applyTagSuggestions } from "@/media/tag-suggestions";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Apply the ticked suggestions on the Suggested tags screen, then back to it for the next lot. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const screen = `/artists/${encodeURIComponent(artist)}/media/tags/suggestions`;
  return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
    const choices = tagChoicesFrom(form);
    if (choices.length === 0) throw new WorkspaceError("bulk-nothing-chosen");
    if (choices.length > MAX_BULK_ITEMS) throw new WorkspaceError("bulk-too-many");
    const applied = await applyTagSuggestions(getDb(), signedIn.staff, artist, choices);
    return `${screen}?applied=${applied}`;
  });
}
