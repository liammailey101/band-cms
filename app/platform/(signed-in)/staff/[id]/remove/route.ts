import { getDb } from "@/db/client";
import { removePlatformStaff } from "@/platform/platform-staff";
import { handlePlatformForm } from "@/platform/request-context";

type Context = { params: Promise<{ id: string }> };

/** A Platform owner removes someone from Platform staff. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return handlePlatformForm(
    request,
    `/staff/${id}`,
    async (actor) => {
      await removePlatformStaff(getDb(), actor, id);
      return "/staff?removed=1";
    },
    { ownerOnly: true },
  );
}
