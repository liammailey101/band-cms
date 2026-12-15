import { getDb } from "@/db/client";
import { setAiPausedAs } from "@/platform/ai-spend";
import { field, handlePlatformForm } from "@/platform/request-context";

/** Pause the AI site creator for everyone, or let it run again, with a reason (#277). Platform owners only. */
export async function POST(request: Request) {
  return handlePlatformForm(
    request,
    "/ai-spend?form=pause#pause",
    async (actor, form) => {
      const paused = field(form, "paused") === "yes";
      await setAiPausedAs(getDb(), actor, { paused, reason: field(form, "reason") });
      return `/ai-spend?${paused ? "paused" : "running"}=1#pause`;
    },
    { ownerOnly: true },
  );
}
