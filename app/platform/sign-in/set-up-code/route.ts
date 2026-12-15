import { getDb } from "@/db/client";
import { field, handleSecondStep } from "@/platform/request-context";
import { finishTotpSetup } from "@/platform/sign-in";

/** First sign-in: the authenticator app's first code finishes setting it up. */
export async function POST(request: Request) {
  return handleSecondStep(request, "form", async (found, req) => finishTotpSetup(getDb(), found, field(await req.formData(), "code")));
}
