import { getDb } from "@/db/client";
import { changePlatformRole } from "@/platform/platform-staff";
import { field, handlePlatformForm } from "@/platform/request-context";

type Context = { params: Promise<{ id: string }> };

/** A Platform owner changes someone's role. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return handlePlatformForm(
    request,
    `/staff/${id}`,
    async (actor, form) => {
      await changePlatformRole(getDb(), actor, id, field(form, "role"));
      return `/staff/${id}?saved=1`;
    },
    { ownerOnly: true },
  );
}
