import { afterAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { testDatabaseUrl } from "../../tests/db";
import { createDb } from "./client";
import { SEARCH_TEXT, searchDocSql, type SearchTable } from "./search-text";

const db = createDb(testDatabaseUrl());
afterAll(() => db.$client.end());

/** A generated column's expression as Postgres prints it back. */
async function storedExpression(tx: Pick<typeof db, "execute">, table: string, column: string) {
  const result = await tx.execute<{ expr: string }>(sql`
    select pg_get_expr(d.adbin, d.adrelid) as expr
    from pg_attrdef d join pg_attribute a on a.attrelid = d.adrelid and a.attnum = d.adnum
    where d.adrelid = ${table}::regclass and a.attname = ${column}`);
  return result.rows[0]?.expr;
}

describe("Site search documents (#153)", () => {
  it("are stored from the same text that search excerpts read", async () => {
    for (const table of Object.keys(SEARCH_TEXT) as SearchTable[]) {
      // Postgres prints an expression its own way: give it ours on a copy of the table, and compare the two as printed.
      const [stored, ours] = await db.transaction(async (tx) => {
        await tx.execute(sql.raw(`create temp table search_check (like ${table}) on commit drop`));
        await tx.execute(sql.raw(`alter table search_check drop column search_doc, add column search_doc tsvector generated always as (${searchDocSql(table)}) stored`));
        return [await storedExpression(tx, table, "search_doc"), await storedExpression(tx, "search_check", "search_doc")];
      });
      expect(stored, table).toBeTruthy();
      expect(stored, table).toBe(ours);
    }
  });
});
