import { sessionTokenFromCookie } from "@/admin/request-context";
import { findSignedInStaff } from "@/admin/sign-in";
import { WorkspaceError } from "@/admin/workspace-error";
import { getDb } from "@/db/client";
import { wizardPhotoBytes } from "@/wizard/site-wizards";

type Context = { params: Promise<{ workspace: string; wizard: string; photo: string }> };

/** A photo given in a New Site wizard, for those who may see the wizard. Its type was checked by its bytes on upload. */
export async function GET(_request: Request, { params }: Context) {
  const { workspace, wizard, photo } = await params;
  const db = getDb();
  const signedIn = await findSignedInStaff(db, { workspaceSlug: workspace, sessionToken: await sessionTokenFromCookie() });
  const found = signedIn
    ? await wizardPhotoBytes(db, signedIn.staff, wizard, photo).catch((error: unknown) => {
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
