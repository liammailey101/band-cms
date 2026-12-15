import { getDb } from "@/db/client";
import { exportClosedArtistAs } from "@/platform/closed-workspaces";
import { devMailer } from "@/email/dev-mailer";
import { field, handlePlatformDownload, platformOrigin } from "@/platform/request-context";
import { adminOriginBeside } from "@/platform/workspace-invitations";

type Context = { params: Promise<{ id: string; artistId: string }> };

/** Download one Artist's full export from a Closed Workspace, for its customer. With a reason; Platform owners only; logged and owners emailed. */
export async function POST(request: Request, { params }: Context) {
  const { id, artistId } = await params;
  return handlePlatformDownload(request, `/workspaces/${id}?form=export#closing`, async (actor, form) => {
    const exported = await exportClosedArtistAs(getDb(), actor, { workspaceId: id, artistId, reason: field(form, "reason") }, { mailer: devMailer(), adminOrigin: adminOriginBeside(platformOrigin(request.headers)) });
    return { filename: exported.filename, contentType: "application/zip", body: exported.stream };
  });
}
