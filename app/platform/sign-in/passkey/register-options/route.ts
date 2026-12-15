import { getDb } from "@/db/client";
import { handlePasskeyOptions, relyingParty } from "@/platform/request-context";
import { passkeyRegistrationOptions } from "@/platform/sign-in";

/** First sign-in: what the browser needs to make a passkey. */
export async function POST(request: Request) {
  return handlePasskeyOptions(request, (found) => passkeyRegistrationOptions(getDb(), found, relyingParty(request.headers)));
}
