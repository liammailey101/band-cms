import { afterEach, describe, expect, it } from "vitest";
import { testDatabaseUrl } from "../../tests/db";
import { setLogSink } from "../observability/log";
import { createDb } from "./client";
import { sql } from "drizzle-orm";

afterEach(() => setLogSink(null));

describe("query timing", () => {
  it("logs a query slower than the threshold with its duration and SQL, not its parameters", async () => {
    const lines: Record<string, unknown>[] = [];
    setLogSink((l) => lines.push(JSON.parse(l)));
    const db = createDb(testDatabaseUrl(), { slowQueryMs: 50 });

    await db.execute(sql`select pg_sleep(0.1), ${"private-value"}::text`);
    await db.execute(sql`select 1`);
    await db.$client.end();

    expect(lines).toHaveLength(1);
    expect(lines[0]).toMatchObject({ level: "warn", event: "db.query.slow" });
    expect(lines[0].durationMs as number).toBeGreaterThanOrEqual(90);
    expect(lines[0].sql).toContain("pg_sleep");
    expect(JSON.stringify(lines)).not.toContain("private-value");
  });

  it("times queries inside transactions too", async () => {
    const lines: Record<string, unknown>[] = [];
    setLogSink((l) => lines.push(JSON.parse(l)));
    const db = createDb(testDatabaseUrl(), { slowQueryMs: 50 });

    await db.transaction((tx) => tx.execute(sql`select pg_sleep(0.1)`));
    await db.$client.end();

    expect(lines.map((l) => l.event)).toEqual(["db.query.slow"]);
  });
});
