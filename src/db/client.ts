import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import path from "node:path";
import { Pool } from "pg";
import * as schema from "./schema";

export type Db = ReturnType<typeof createDb>;

export function createDb(connectionString: string) {
  const pool = new Pool({ connectionString });
  return drizzle(pool, { schema });
}

export async function runMigrations(db: Db) {
  await migrate(db, {
    migrationsFolder: path.join(process.cwd(), "drizzle"),
  });
}

let appDb: Db | undefined;

/** The app's shared database connection, from DATABASE_URL. */
export function getDb(): Db {
  if (!appDb) {
    const url = process.env.DATABASE_URL;
    if (!url) throw new Error("DATABASE_URL is not set");
    appDb = createDb(url);
  }
  return appDb;
}
