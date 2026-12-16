import { getDb } from "@/db/client";
import { devMailer } from "@/email/dev-mailer";
import { addPlatformStaffAs } from "@/platform/platform-staff";
import { field, handlePlatformForm, platformOrigin } from "@/platform/request-context";
import { requestPlatformSignInLink } from "@/platform/sign-in";

/** A Platform owner adds Platform staff, who are emailed a sign-in link. */
export async function POST(request: Request) {
  return handlePlatformForm(
    request,
    "/staff/new",
    async (actor, form) => {
      const db = getDb();
      const added = await addPlatformStaffAs(db, actor, { name: field(form, "name"), email: field(form, "email"), role: field(form, "role") });
      await requestPlatformSignInLink(db, devMailer(), { email: added.email, origin: platformOrigin(request.headers) });
      return "/staff?added=1";
    },
    { ownerOnly: true },
  );
}
