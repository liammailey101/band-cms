import { sql } from "drizzle-orm";
import { createDb, type Db } from "../src/db/client";

export function testDatabaseUrl() {
  return (
    process.env.TEST_DATABASE_URL ??
    "postgres://bandcms:bandcms@localhost:5432/bandcms_test"
  );
}

/** A connection to the test database, emptied before each test. */
export function useTestDb(hooks: {
  beforeEach: (fn: () => Promise<void>) => void;
  afterAll: (fn: () => Promise<void>) => void;
}): Db {
  const db = createDb(testDatabaseUrl());
  hooks.beforeEach(async () => {
    await db.execute(sql`TRUNCATE workspaces, platform_staff, platform_log CASCADE`);
  });
  hooks.afterAll(async () => {
    await db.$client.end();
  });
  return db;
}
