import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import path from "node:path";
import { Pool, type PoolClient } from "pg";
import { log } from "../observability/log";
import * as schema from "./schema";

export type Db = ReturnType<typeof createDb>;

/** Queries slower than this are logged as `db.query.slow`. */
const DEFAULT_SLOW_QUERY_MS = 200;

export function createDb(connectionString: string, options: { slowQueryMs?: number } = {}) {
  const pool = new Pool({ connectionString });
  const slowQueryMs = options.slowQueryMs ?? (Number(process.env.SLOW_QUERY_MS) || DEFAULT_SLOW_QUERY_MS);
  // Every query, in a transaction or not, runs on a pooled client: time them all there.
  pool.on("connect", (client) => timeQueries(client, slowQueryMs));
  return drizzle(pool, { schema });
}

/** Log any query on this client slower than `slowQueryMs`, with its SQL text but never its parameters. */
function timeQueries(client: PoolClient, slowQueryMs: number) {
  const query = client.query.bind(client) as (...args: unknown[]) => unknown;
  (client as { query: unknown }).query = (...args: unknown[]) => {
    const started = performance.now();
    const done = () => {
      const durationMs = Math.round(performance.now() - started);
      if (durationMs < slowQueryMs) return;
      const first = args[0];
      const text = typeof first === "string" ? first : (first as { text?: string } | undefined)?.text;
      log.warn("db.query.slow", { durationMs, sql: String(text ?? "").slice(0, 500) });
    };
    // pg calls back when given a callback (as Pool.query does) and returns a promise otherwise.
    const last = args.length - 1;
    if (typeof args[last] === "function") {
      const callback = args[last] as (...results: unknown[]) => void;
      args[last] = (...results: unknown[]) => {
        done();
        callback(...results);
      };
      return query(...args);
    }
    const result = query(...args);
    return result instanceof Promise ? result.finally(done) : result;
  };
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
