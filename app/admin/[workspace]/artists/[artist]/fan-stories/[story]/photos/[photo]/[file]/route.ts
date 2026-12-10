import { mayOnArtist } from "@/admin/permissions";
import { sessionTokenFromCookie } from "@/admin/request-context";
import { findSignedInStaff } from "@/admin/sign-in";
import { getDb } from "@/db/client";
import { readFanStoryPhoto } from "@/fans/fan-stories";
import { imageResponse } from "@/media/serve";

type Context = { params: Promise<{ workspace: string; artist: string; story: string; photo: string; file: string }> };

/** A Fan story photo for Staff reviewing the story, whatever its status. */
export async function GET(_request: Request, { params }: Context) {
  const { workspace, artist, story, photo, file } = await params;
  const db = getDb();
  const signedIn = await findSignedInStaff(db, { workspaceSlug: workspace, sessionToken: await sessionTokenFromCookie() });
  const bytes = signedIn && (await mayOnArtist(db, signedIn.staff, artist, "approve-content")) ? await readFanStoryPhoto(db, artist, photo, file, { approvedOnly: false, storyId: story }) : null;
  if (!bytes) return new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
  return imageResponse(bytes, { cache: "revalidate" });
}
