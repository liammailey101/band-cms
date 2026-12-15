import { getDb } from "@/db/client";
import { handleSecondStep, relyingParty } from "@/platform/request-context";
import { signInWithPasskey } from "@/platform/sign-in";

/** Second step: check the passkey's answer and sign in. */
export async function POST(request: Request) {
  return handleSecondStep(request, "json", async (found, req) => signInWithPasskey(getDb(), found, await req.json().catch(() => ({})), relyingParty(req.headers)));
}
