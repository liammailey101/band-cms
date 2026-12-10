import { handleStaffForm } from "../admin/request-context";

type Context = { params: Promise<{ workspace: string; site: string; version?: string }> };
type SignedIn = Parameters<Parameters<typeof handleStaffForm>[3]>[0];

/**
 * A POST handler for one Theme screen action. The action makes the change
 * (which checks the caller's role) and may return where to go next; by
 * default it returns to the Theme screen, with `done` in the query string.
 */
export function themeAction(
  done: string,
  action: (input: { signedIn: SignedIn; siteId: string; version: string; form: FormData; request: Request }) => Promise<string | void>,
) {
  return async function POST(request: Request, { params }: Context) {
    const { workspace, site, version = "" } = await params;
    const screen = `/sites/${encodeURIComponent(site)}/theme`;
    return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
      const next = await action({ signedIn, siteId: site, version, form, request });
      return next ?? `${screen}?${done}=1`;
    });
  };
}
