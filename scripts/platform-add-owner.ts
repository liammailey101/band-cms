import { count } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { platformStaff } from "../src/db/schema";
import { PlatformError } from "../src/platform/platform-error";
import { addPlatformStaff } from "../src/platform/platform-staff";
import { platformDomain } from "../src/routing/platform-domain";

/**
 * Create the first Platform owner at deploy (ADR 0012). It refuses once there
 * are any Platform staff: after that, Platform owners add them in the
 * Platform admin.
 *   npm run platform:add-owner -- <email> [name]
 */
const [email, ...nameParts] = process.argv.slice(2);
if (!email) throw new Error("Usage: npm run platform:add-owner -- <email> [name]");
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const db = createDb(url);
try {
  const [existing] = await db.select({ n: count() }).from(platformStaff);
  if (existing.n > 0) throw new Error("There are Platform staff already: a Platform owner adds more in the Platform admin (Platform staff).");
  const owner = await addPlatformStaff(db, { email, name: nameParts.join(" ") || email.split("@")[0], role: "owner" }, { script: "npm run platform:add-owner" });
  console.log("%s is a Platform owner. Sign in at https://platform.%s/sign-in (emailed link, then set up a passkey or authenticator app).", owner.email, platformDomain());
} catch (error) {
  if (!(error instanceof PlatformError)) throw error;
  console.error(error.message);
  process.exitCode = 1;
} finally {
  await db.$client.end();
}
