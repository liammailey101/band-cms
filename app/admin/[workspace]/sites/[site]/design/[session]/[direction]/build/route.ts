import { handleStaffForm } from "@/admin/request-context";
import { buildFromDirection } from "@/ai/design-sessions";
import { getDb } from "@/db/client";

type Context = {
  params: Promise<{
    workspace: string;
    site: string;
    session: string;
    direction: string;
  }>;
};

/**
 * Build the Site from a Design direction: its Pages into Drafts, its look
 * into an unpublished Theme version. If that would replace unpublished
 * changes on any Page, the screen asks first and posts again with
 * `replaceDrafts=yes`.
 */
export async function POST(request: Request, { params }: Context) {
  const { workspace, site, session, direction } = await params;
  const screen = `/sites/${encodeURIComponent(site)}/design?session=${encodeURIComponent(session)}`;
  return handleStaffForm(request, workspace, screen, async (signedIn, form) => {
    const built = await buildFromDirection(
      getDb(),
      signedIn.staff,
      site,
      session,
      direction,
      { replaceDrafts: form.get("replaceDrafts") === "yes" },
    );
    if ("draftsInTheWay" in built)
      return `${screen}&confirm=${encodeURIComponent(direction)}#confirm-build`;
    const counts = `made=${built.made}&changed=${built.changed}&skipped=${built.skipped}&theme=${built.themeVersion === null ? "same" : "new"}`;
    return `${screen}&built=${encodeURIComponent(direction)}&${counts}#design-${encodeURIComponent(session)}`;
  });
}
