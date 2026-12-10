import { field, handleStaffForm } from "../admin/request-context";

type Params = { workspace: string; page: string; component?: string };
type Context = { params: Promise<Params> };
type SignedIn = Parameters<Parameters<typeof handleStaffForm>[3]>[0];

/**
 * A POST handler for one Page builder action. The action does the change
 * (which checks the caller's role) and may return where to go next; by
 * default, and on refusal, the builder screen for the Page is shown again,
 * scrolled to the Component concerned.
 */
export function pageAction(
  action: (input: { signedIn: SignedIn; pageId: string; componentId: string; form: FormData; field: (name: string) => string }) => Promise<string | void>,
) {
  return async function POST(request: Request, { params }: Context) {
    const { workspace, page, component = "" } = await params;
    const builder = `/pages/${encodeURIComponent(page)}${component ? `?component=${encodeURIComponent(component)}#c-${encodeURIComponent(component)}` : ""}`;
    return handleStaffForm(request, workspace, builder, async (signedIn, form) => {
      const next = await action({
        signedIn,
        pageId: page,
        componentId: component,
        form,
        field: (name) => field(form, name),
      });
      return next ?? builder;
    });
  };
}
