import type { Actor } from "@/admin/permissions";
import { sessionTokenFromCookie } from "@/admin/request-context";
import { findSignedInStaff } from "@/admin/sign-in";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import type { Db } from "@/db/client";

type Found = { bytes: Uint8Array; contentType: string } | null;

/**
 * A picture kept with a New Site wizard (a photo or an inspiration image), for
 * those who may see the wizard; a 404 for anyone else. Its type was checked by
 * its bytes on upload; it is served so a browser can't run it as anything else.
 */
export async function wizardFileResponse(workspace: string, find: (db: Db, staff: Actor) => Promise<Found>) {
  const db = getDb();
  const signedIn = await findSignedInStaff(db, { workspaceSlug: workspace, sessionToken: await sessionTokenFromCookie() });
  const found = signedIn
    ? await find(db, signedIn.staff).catch((error: unknown) => {
        if (error instanceof WorkspaceError) return null;
        throw error;
      })
    : null;
  if (!found) return new Response("Not found", { status: 404, headers: { "content-type": "text/plain" } });
  return new Response(Buffer.from(found.bytes), {
    headers: {
      "content-type": found.contentType,
      "cache-control": "private, no-cache",
      "x-content-type-options": "nosniff",
      "content-security-policy": "default-src 'none'; sandbox",
    },
  });
}
