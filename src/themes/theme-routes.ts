import { handleStaffForm, type SignedIn } from "../admin/request-context";

type Context = { params: Promise<{ workspace: string; site: string; version?: string; saved?: string }> };

/**
 * A POST handler for one Look screen action (#298; the Theme screen before). The action makes the change
 * (which checks the caller's role) and may return where to go next; by
 * returns which notice the Look screen shows, or a whole address to go to.
 */
export function themeAction(
  action: (input: { signedIn: SignedIn; siteId: string; version: string; savedThemeId: string; form: FormData; request: Request }) => Promise<string>,
  options: { errorAnchor?: string; errorPath?: string } = {},
) {
  return async function POST(request: Request, { params }: Context) {
    const { workspace, site, version = "", saved = "" } = await params;
    const screen = `/sites/${encodeURIComponent(site)}/look`;
    const onError = `${screen}${options.errorPath ?? ""}${options.errorAnchor ? `#${options.errorAnchor}` : ""}`;
    return handleStaffForm(request, workspace, onError, async (signedIn, form) => {
      const next = await action({ signedIn, siteId: site, version, savedThemeId: saved, form, request });
      return /^https?:\/\//.test(next) ? next : `${screen}?${next}=1`;
    });
  };
}
