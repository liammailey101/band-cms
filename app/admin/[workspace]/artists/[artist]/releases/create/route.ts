import { releaseInput } from "@/admin/release-form";
import { handleStaffForm } from "@/admin/request-context";
import { createRelease } from "@/content/releases";
import { getDb } from "@/db/client";

type Context = { params: Promise<{ workspace: string; artist: string }> };

/** Add a Release as a Draft, then open it. */
export async function POST(request: Request, { params }: Context) {
  const { workspace, artist } = await params;
  const list = `/artists/${encodeURIComponent(artist)}/releases`;
  return handleStaffForm(request, workspace, `${list}/new`, async (signedIn, form) => {
    const release = await createRelease(getDb(), signedIn.staff, artist, releaseInput(form));
    return `${list}/${release.id}?saved=1`;
  });
}
