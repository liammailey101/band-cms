import { getDb } from "@/db/client";
import { field, handleSecondStep } from "@/platform/request-context";
import { signInWithCode } from "@/platform/sign-in";

/** Second step: a code from the authenticator app set up before. */
export async function POST(request: Request) {
  return handleSecondStep(request, "form", async (found, req) => signInWithCode(getDb(), found, field(await req.formData(), "code")));
}
