import { afterAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { testDatabaseUrl } from "../../tests/db";
import { createDb } from "./client";
import { SEARCH_TEXT } from "./search-text";

const db = createDb(testDatabaseUrl());
afterAll(() => db.$client.end());

describe("indexes (#150)", () => {
  it("indexes every column that ties a row to its owner (deleted with it), so finding a Page's Components or a Site's rows never scans the whole table", async () => {
    const owners = await db.execute<{ owner: string; indexed: boolean }>(sql`
      select c.conrelid::regclass || '.' || a.attname as owner,
        exists (
          select 1 from pg_index i
          where i.indrelid = c.conrelid and i.indkey[0] = c.conkey[1] and i.indpred is null
        ) as indexed
      from pg_constraint c
      join pg_attribute a on a.attrelid = c.conrelid and a.attnum = c.conkey[1]
      where c.contype = 'f' and c.confdeltype = 'c' and array_length(c.conkey, 1) = 1
      order by 1`);

    expect(owners.rows.length).toBeGreaterThan(20);
    expect(owners.rows.filter((row) => !row.indexed).map((row) => row.owner)).toEqual([]);
  });

  it("finds a Page's Components in order by index", async () => {
    // The test database is too small for the planner to prefer an index, so ask it what it would use.
    const plan = await db.transaction(async (tx) => {
      await tx.execute(sql`set local enable_seqscan = off`);
      return tx.execute<{ "QUERY PLAN": string }>(sql`
        explain select * from component_instances
        where page_id = '00000000-0000-0000-0000-000000000000' order by position`);
    });

    expect(plan.rows.map((row) => row["QUERY PLAN"]).join("\n")).toContain("component_instances_page_position");
  });

  it("finds Site search matches by index in every searchable table (#153)", async () => {
    for (const table of Object.keys(SEARCH_TEXT)) {
      const plan = await db.transaction(async (tx) => {
        await tx.execute(sql`set local enable_seqscan = off`);
        return tx.execute<{ "QUERY PLAN": string }>(sql`
          explain select id from ${sql.identifier(table)} where search_doc @@ websearch_to_tsquery('english', 'derry')`);
      });
      expect(plan.rows.map((row) => row["QUERY PLAN"]).join("\n")).toContain(`${table}_search`);
    }
  });
});
