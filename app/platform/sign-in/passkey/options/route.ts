import { getDb } from "@/db/client";
import { handlePasskeyOptions, relyingParty } from "@/platform/request-context";
import { passkeyAuthenticationOptions } from "@/platform/sign-in";

/** Second step: what the browser needs to use one of this person's passkeys. */
export async function POST(request: Request) {
  return handlePasskeyOptions(request, (found) => passkeyAuthenticationOptions(getDb(), found, relyingParty(request.headers)));
}
