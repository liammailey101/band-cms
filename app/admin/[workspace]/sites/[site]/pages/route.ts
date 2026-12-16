import { field, handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { createPage } from "@/page-builder/page-builder";

type Context = { params: Promise<{ workspace: string; site: string }> };

/** Create a Page on a Site, then open it in the builder. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site } = await params;
  return handleStaffForm(request, workspace, `/sites/${encodeURIComponent(site)}/new`, async (signedIn, form) => {
    const page = await createPage(getDb(), signedIn.staff, site, { title: field(form, "title"), slug: field(form, "slug") });
    return `/pages/${page.id}`;
  });
}
