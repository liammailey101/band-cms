import { setSiteFreeUntil } from "../src/billing/billing";
import { eq } from "drizzle-orm";
import { changePlusFeatures } from "../src/billing/plan";
import { createDb } from "../src/db/client";
import { sites } from "../src/db/schema";

/**
 * Mark a Site free until a date, or billed again: for us, never Workspaces.
 *   npm run billing:free-site -- undertones 2027-12-10
 *   npm run billing:free-site -- undertones none
 * "plus" or "pro" after the date puts the Site on that Plan too (the pilot's Sites are on Pro, free):
 *   npm run billing:free-site -- undertones 2027-12-10 pro
 * Moving a Site back to Standard is done on the Billing screen, which stops its Plus features first.
 */
const [subdomain, until, plan] = process.argv.slice(2);
if (!subdomain || !until) throw new Error("Usage: npm run billing:free-site -- <site address> <YYYY-MM-DD | none> [plus | pro]");
if (plan !== undefined && plan !== "plus" && plan !== "pro") throw new Error(`Only "plus" or "pro" can be given here, not ${plan}: move a Site back to Standard on the Billing screen`);
const date = until === "none" ? null : new Date(`${until}T00:00:00Z`);
if (date && Number.isNaN(date.getTime())) throw new Error(`Not a date: ${until}`);
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const db = createDb(url);
await setSiteFreeUntil(db, subdomain, date, plan);
if (plan) {
  // Start the Plus features (Pro has them all), as the owner's Billing screen does, such as the Link-in-bio page.
  const [site] = await db.select({ id: sites.id }).from(sites).where(eq(sites.subdomain, subdomain));
  await db.transaction((tx) => changePlusFeatures(tx, site.id, "plus"));
}
await db.$client.end();
console.log(date ? "%s is free until %s" : "%s is billed as usual", subdomain, until);
if (plan) console.log("%s is on %s", subdomain, plan);
