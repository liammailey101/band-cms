import { createHash, randomBytes } from "node:crypto";

/** A new unguessable token for a link (sign-in, preview). Store only its hash. */
export function newToken() {
  return randomBytes(32).toString("base64url");
}

export function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
