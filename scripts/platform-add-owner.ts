import { createDb } from "../src/db/client";
import { PlatformError } from "../src/platform/platform-error";
import { addPlatformStaff } from "../src/platform/platform-staff";
import { platformDomain } from "../src/routing/platform-domain";

/**
 * Create the first Platform owner at deploy (ADR 0012). After that, Platform
 * owners add Platform staff in the Platform admin.
 *   npm run platform:add-owner -- <email> [name]
 */
const [email, ...nameParts] = process.argv.slice(2);
if (!email) throw new Error("Usage: npm run platform:add-owner -- <email> [name]");
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const db = createDb(url);
try {
  const owner = await addPlatformStaff(db, { email, name: nameParts.join(" ") || email.split("@")[0], role: "owner" });
  console.log("%s is a Platform owner. Sign in at https://platform.%s/sign-in (emailed link, then set up a passkey or authenticator app).", owner.email, platformDomain());
} catch (error) {
  if (!(error instanceof PlatformError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
