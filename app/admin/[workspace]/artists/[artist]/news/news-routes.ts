import { field, handleStaffForm, type SignedIn } from "@/admin/request-context";

type Context = { params: Promise<{ workspace: string; artist: string; post: string }> };

/**
 * A POST handler for one News post action. On success it goes where the
 * action says (by default back to the post with `?<done>=1`); on refusal, back
 * to the post form with the reason.
 */
export function newsPostAction(
  done: string,
  action: (input: { signedIn: SignedIn; artistId: string; postId: string; form: FormData; field: (name: string) => string }) => Promise<string | void>,
) {
  return async function POST(request: Request, { params }: Context) {
    const { workspace, artist, post } = await params;
    const postPath = `/artists/${encodeURIComponent(artist)}/news/${encodeURIComponent(post)}`;
    return handleStaffForm(request, workspace, postPath, async (signedIn, form) => {
      const next = await action({ signedIn, artistId: artist, postId: post, form, field: (name) => field(form, name) });
      return next ?? `${postPath}?${done}=1`;
    });
  };
}
