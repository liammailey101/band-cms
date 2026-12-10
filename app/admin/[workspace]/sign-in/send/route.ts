import { adminOrigin, adminPath } from "@/admin/request-context";
import { requestSignInLink } from "@/admin/sign-in";
import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";

type Context = { params: Promise<{ workspace: string }> };

/** Sign-in form submission: email a link, then show the same message whoever asked. */
export async function POST(request: Request, { params }: Context) {
  const { workspace: workspaceSlug } = await params;
  const form = await request.formData();
  const email = String(form.get("email") ?? "");

  if (email) {
    await requestSignInLink(getDb(), devMailer(), {
      workspaceSlug,
      email,
      adminOrigin: adminOrigin(request.headers),
    });
  }
  return seeOther(adminPath(workspaceSlug, "/sign-in?sent=1"));
}

function seeOther(location: string) {
  return new Response(null, { status: 303, headers: { location } });
}
