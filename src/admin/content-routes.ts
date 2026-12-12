import type { ContentSection } from "./content-types";
import { field, handleStaffForm, handleStaffJson, type SignedIn } from "./request-context";

type Params = { workspace: string; artist: string; item: string };
type Context = { params: Promise<Params> };

/**
 * A POST handler for one action on a Content item (see src/admin/content-types.ts) at
 * `/artists/<artist>/<section>/<item>`. On success it goes where the action
 * says, by default back to the item with `?<done>=1`; on refusal, back to the
 * item's form with the reason.
 */
export function contentItemAction(
  section: ContentSection,
  done: string,
  action: (input: { signedIn: SignedIn; artistId: string; itemId: string; form: FormData; field: (name: string) => string }) => Promise<string | void>,
) {
  return async function POST(request: Request, { params }: Context) {
    const { workspace, artist, item } = await params;
    const itemPath = `/artists/${encodeURIComponent(artist)}/${section}/${encodeURIComponent(item)}`;
    return handleStaffForm(request, workspace, itemPath, async (signedIn, form) => {
      const next = await action({ signedIn, artistId: artist, itemId: item, form, field: (name) => field(form, name) });
      return next ?? `${itemPath}?${done}=1`;
    });
  };
}

/** The header the save bar's autosave sends (src/admin/components/save-bar.tsx): answer in JSON, not with a redirect. */
export const AUTOSAVE_HEADER = "x-bc-autosave";

type ItemAction = Parameters<typeof contentItemAction>[2];

/**
 * Save a Content item's form to its Draft. Sent by the form, it goes back to the item with `?saved=1`;
 * sent by autosave, it answers `{ saved: true }`, or the first problem as JSON. Never touches what is live.
 */
export function contentDraftSave(section: ContentSection, action: ItemAction) {
  const byForm = contentItemAction(section, "saved", action);
  return async function POST(request: Request, context: Context) {
    if (request.headers.get(AUTOSAVE_HEADER) !== "1") return byForm(request, context);
    const { workspace, artist, item } = await context.params;
    return handleStaffJson(request, workspace, async (signedIn, form) => {
      await action({ signedIn, artistId: artist, itemId: item, form, field: (name) => field(form, name) });
      return { saved: true };
    });
  };
}
