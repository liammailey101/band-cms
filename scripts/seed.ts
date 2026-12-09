import { createDb } from "../src/db/client";
import { seed } from "../src/db/seed";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const db = createDb(url);
await seed(db);
await db.$client.end();
console.log("Seed data in place: http://undertones.%s:3000", process.env.PLATFORM_DOMAIN ?? "bandcms.localhost");
