import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";
import { log } from "../observability/log";

/**
 * Secrets we must be able to read back, such as an Artist's mailing list API
 * key, encrypted at rest with AES-256-GCM under `SECRETS_KEY` (32 bytes,
 * base64). Stored as `v1:<iv>:<tag>:<ciphertext>` in base64url, so a later
 * key or scheme can sit beside it. Local development without a key uses a
 * fixed development key (logged once); in production, storing or reading one
 * fails until the key is set.
 */

const DEV_KEY = createHash("sha256").update("band-cms local development only").digest();
let warned = false;

function key(): Buffer {
  const configured = process.env.SECRETS_KEY;
  if (configured) {
    const bytes = Buffer.from(configured, "base64");
    if (bytes.length !== 32) throw new Error("SECRETS_KEY must be 32 bytes, base64-encoded (openssl rand -base64 32)");
    return bytes;
  }
  if (process.env.NODE_ENV === "production") {
    throw new Error("SECRETS_KEY is not set: it is needed to store connected services' API keys");
  }
  if (!warned) {
    warned = true;
    log.warn("secrets.dev_key", { note: "SECRETS_KEY is not set; using the local development key" });
  }
  return DEV_KEY;
}

export function encryptSecret(plain: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  const encrypted = Buffer.concat([cipher.update(plain, "utf8"), cipher.final()]);
  return ["v1", iv, cipher.getAuthTag(), encrypted].map((part) => (typeof part === "string" ? part : part.toString("base64url"))).join(":");
}

/** The secret, or null if it can't be read (another key, or tampered with). */
export function decryptSecret(stored: string): string | null {
  const [version, iv, tag, data] = stored.split(":");
  if (version !== "v1" || !iv || !tag || data === undefined) return null;
  // A missing or malformed SECRETS_KEY throws: a setup mistake, not an unreadable secret.
  const secretsKey = key();
  try {
    const decipher = createDecipheriv("aes-256-gcm", secretsKey, Buffer.from(iv, "base64url"));
    decipher.setAuthTag(Buffer.from(tag, "base64url"));
    return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
  } catch {
    return null;
  }
}
