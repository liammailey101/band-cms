import { setSiteFreeUntil } from "../src/billing/billing";
import { createDb } from "../src/db/client";

/**
 * Mark a Site free until a date, or billed again: for us, never Workspaces.
 *   npm run billing:free-site -- undertones 2027-12-10
 *   npm run billing:free-site -- undertones none
 */
const [subdomain, until] = process.argv.slice(2);
if (!subdomain || !until) throw new Error("Usage: npm run billing:free-site -- <site address> <YYYY-MM-DD | none>");
const date = until === "none" ? null : new Date(`${until}T00:00:00Z`);
if (date && Number.isNaN(date.getTime())) throw new Error(`Not a date: ${until}`);
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const db = createDb(url);
await setSiteFreeUntil(db, subdomain, date);
await db.$client.end();
console.log(date ? "%s is free until %s" : "%s is billed as usual", subdomain, until);
