import { syncAllBandsintown } from "../src/content/bandsintown";
import { createDb } from "../src/db/client";

/** The scheduled Bandsintown sync, run by hand: every connected Artist's Gigs brought up to date. */
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const db = createDb(url);
const result = await syncAllBandsintown(db);
await db.$client.end();
console.log("Bandsintown sync: %d Artists, %d failed", result.artists, result.failed);
