import type { ContentSection } from "./content-types";
import { AUTOSAVE_HEADER } from "./autosave";
import { adminOrigin, field, handleStaffForm, handleStaffJson, type SignedIn } from "./request-context";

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
  action: (input: ItemActionInput) => Promise<string | void>,
) {
  return async function POST(request: Request, { params }: Context) {
    const { workspace, artist, item } = await params;
    const itemPath = `/artists/${encodeURIComponent(artist)}/${section}/${encodeURIComponent(item)}`;
    return handleStaffForm(request, workspace, itemPath, async (signedIn, form) => {
      const next = await action(actionInput(signedIn, artist, item, form, { itemPath, origin: adminOrigin(request.headers) }));
      return next ?? `${itemPath}?${done}=1`;
    });
  };
}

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
      await action(actionInput(signedIn, artist, item, form, { itemPath: `/artists/${encodeURIComponent(artist)}/${section}/${encodeURIComponent(item)}`, origin: adminOrigin(request.headers) }));
      return { saved: true };
    });
  };
}

export type ItemActionInput = {
  signedIn: SignedIn;
  artistId: string;
  itemId: string;
  form: FormData;
  field: (name: string) => string;
  /** The item's screen, under the Workspace's address. */
  itemPath: string;
  /** The admin's own origin, such as "https://admin.bandcms.com". */
  origin: string;
};

function actionInput(signedIn: SignedIn, artistId: string, itemId: string, form: FormData, at: { itemPath: string; origin: string }): ItemActionInput {
  return { signedIn, artistId, itemId, form, field: (name: string) => field(form, name), ...at };
}
