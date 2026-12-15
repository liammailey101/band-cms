import { handleStaffForm } from "@/admin/request-context";
import { getDb } from "@/db/client";
import { answerWaitingLink } from "@/wizard/inspiration";

type Context = { params: Promise<{ workspace: string; wizard: string; link: string }> };

/** Screenshots for a site Band CMS couldn't capture itself. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, wizard, link } = await params;
  return handleStaffForm(request, workspace, `/new-site/${wizard}/links`, async (signedIn, form) => {
    const screenshots = form.getAll("screenshots").filter((value): value is File => typeof value !== "string");
    await answerWaitingLink(getDb(), signedIn.staff, wizard, link, { screenshots });
    return `/new-site/${wizard}/links?added=1`;
  });
}
