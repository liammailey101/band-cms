import { getDb } from "@/db/client";
import { resetSecondStep } from "@/platform/platform-staff";
import { handlePlatformForm } from "@/platform/request-context";

type Context = { params: Promise<{ id: string }> };

/** A Platform owner clears someone's second step after a lost phone or passkey. */
export async function POST(request: Request, { params }: Context) {
  const { id } = await params;
  return handlePlatformForm(
    request,
    `/staff/${id}`,
    async (actor) => {
      await resetSecondStep(getDb(), actor, id);
      return `/staff/${id}?reset=1`;
    },
    { ownerOnly: true },
  );
}
