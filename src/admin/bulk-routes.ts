import { getDb } from "../db/client";
import type { ContentType } from "../db/schema";
import { bulkContentAction, bulkDeleteUnusedMedia, bulkTagMedia, CONTENT_BULK_ACTIONS, MEDIA_BULK_ACTIONS, requireBulkChoice, type BulkResult } from "./bulk-actions";
import { bulkConfirmQuery, bulkResultQuery, cleanBack } from "./bulk-query";
import { CONTENT_TYPES } from "./content-types";
import { tagInputFrom } from "./media-tag-form";
import { field, handleStaffForm, type SignedIn } from "./request-context";
import { WorkspaceError } from "./workspace-error";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/**
 * A list's bulk action, posted with the ticked items (`ids`), the action, and the list's own address
 * settings (`back`) to come back to. An action in `confirmFirst` goes back to the list to ask
 * "Are you sure?"; the result, or a refusal, goes back to the list as it was.
 */
function bulkHandler<A extends string>(
  section: string,
  actions: readonly A[],
  confirmFirst: readonly A[],
  run: (input: { signedIn: SignedIn; artistId: string; action: A; ids: string[]; form: FormData }) => Promise<BulkResult>,
) {
  return async function POST(request: Request, { params }: Context) {
    const { workspace, artist } = await params;
    const listPath = `/artists/${encodeURIComponent(artist)}/${section}`;
    return handleStaffForm(request, workspace, listPath, async (signedIn, form) => {
      const back = cleanBack(field(form, "back"));
      try {
        const action = actions.find((known) => known === field(form, "action"));
        if (!action) throw new WorkspaceError("bulk-action-unknown");
        const ids = form.getAll("ids").map(String);
        requireBulkChoice(ids);
        if (confirmFirst.includes(action) && field(form, "confirmed") !== "yes") return `${listPath}?${bulkConfirmQuery(action, ids, back)}`;
        const result = await run({ signedIn, artistId: artist, action, ids, form });
        return `${listPath}?${bulkResultQuery(action, result, back)}`;
      } catch (error) {
        if (!(error instanceof WorkspaceError)) throw error;
        // Under its own name, so a screen's other forms don't show it as theirs.
        const query = new URLSearchParams(back);
        query.set("bulkError", error.code);
        return `${listPath}?${query}`;
      }
    });
  };
}

/** The bulk actions of a Content list (`/artists/<artist>/<section>/bulk`): publish, and unpublish or delete after "Are you sure?". */
export function contentBulkAction(type: ContentType) {
  return bulkHandler(
    CONTENT_TYPES[type].section,
    CONTENT_BULK_ACTIONS,
    ["unpublish", "delete"],
    ({ signedIn, artistId, action, ids }) => bulkContentAction(getDb(), signedIn.staff, artistId, type, action, ids),
  );
}

/** The media library's bulk actions (`/artists/<artist>/media/bulk`): add or remove the typed tags, or delete what nothing uses after "Are you sure?". */
export const mediaBulkAction = bulkHandler("media", MEDIA_BULK_ACTIONS, ["delete-unused"], ({ signedIn, artistId, action, ids, form }) =>
  action === "delete-unused"
    ? bulkDeleteUnusedMedia(getDb(), signedIn.staff, artistId, ids)
    : bulkTagMedia(getDb(), signedIn.staff, artistId, action, ids, tagInputFrom(form)),
);
