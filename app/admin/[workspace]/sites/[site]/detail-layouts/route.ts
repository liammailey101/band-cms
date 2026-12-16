import { field, handleStaffForm } from "@/admin/request-context";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { contentType, type ContentType } from "@/db/schema";
import { createDetailLayout } from "@/page-builder/page-builder";

type Context = { params: Promise<{ workspace: string; site: string }> };

/** Give a Site its Detail layout for a Content type (or, for News posts, for one tag), then open it in the builder. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site } = await params;
  return handleStaffForm(request, workspace, `/sites/${encodeURIComponent(site)}/layouts`, async (signedIn, form) => {
    const type = field(form, "contentType");
    if (!(contentType.enumValues as readonly string[]).includes(type)) throw new WorkspaceError("content-type-unknown");
    const page = await createDetailLayout(getDb(), signedIn.staff, site, type as ContentType, { tag: field(form, "tag") });
    return `/pages/${page.id}`;
  });
}
