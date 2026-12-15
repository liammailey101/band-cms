import { getDb } from "@/db/client";
import { setAiBudgetAs } from "@/platform/ai-spend";
import { field, handlePlatformForm } from "@/platform/request-context";

/** Set or clear the monthly AI budget (#277). Platform owners only. */
export async function POST(request: Request) {
  return handlePlatformForm(
    request,
    "/ai-spend?form=budget#budget",
    async (actor, form) => {
      await setAiBudgetAs(getDb(), actor, { budget: field(form, "budget") });
      return "/ai-spend?budget-saved=1#budget";
    },
    { ownerOnly: true, keep: ["budget"] },
  );
}
