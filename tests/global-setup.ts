import { sql } from "drizzle-orm";
import { createDb, runMigrations } from "../src/db/client";
import { testDatabaseUrl } from "./db";

/** Rebuild the test database from the migrations once per test run. */
export default async function setup() {
  const db = createDb(testDatabaseUrl());
  await db.execute(sql`DROP SCHEMA IF EXISTS public CASCADE`);
  await db.execute(sql`DROP SCHEMA IF EXISTS drizzle CASCADE`);
  await db.execute(sql`CREATE SCHEMA public`);
  await runMigrations(db);
  await db.$client.end();
}
