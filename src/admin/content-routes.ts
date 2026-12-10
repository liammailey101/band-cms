import { field, handleStaffForm, type SignedIn } from "./request-context";

type Params = { workspace: string; artist: string; item: string };
type Context = { params: Promise<Params> };

/**
 * A POST handler for one action on a Content item (a News post, a Gig, a Release, a Photo gallery) at
 * `/artists/<artist>/<section>/<item>`. On success it goes where the action
 * says, by default back to the item with `?<done>=1`; on refusal, back to the
 * item's form with the reason.
 */
export function contentItemAction(
  section: "news" | "gigs" | "releases" | "photo-galleries",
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
