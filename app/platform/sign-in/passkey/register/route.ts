import { getDb } from "@/db/client";
import { handleSecondStep, relyingParty } from "@/platform/request-context";
import { finishPasskeyRegistration } from "@/platform/sign-in";

/** First sign-in: keep the new passkey and sign in with it. */
export async function POST(request: Request) {
  return handleSecondStep(request, "json", async (found, req) => finishPasskeyRegistration(getDb(), found, await req.json().catch(() => ({})), relyingParty(req.headers)));
}
