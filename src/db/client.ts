import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { AsyncResource } from "node:async_hooks";
import path from "node:path";
import { Pool, type PoolClient } from "pg";
import { log } from "../observability/log";
import * as schema from "./schema";

export type Db = ReturnType<typeof createDb>;

/** Queries slower than this are logged as `db.query.slow`. */
const DEFAULT_SLOW_QUERY_MS = 200;

export function createDb(connectionString: string, options: { slowQueryMs?: number } = {}) {
  const pool = new Pool({ connectionString });
  const fromEnv = Number.parseInt(process.env.SLOW_QUERY_MS ?? "", 10);
  const slowQueryMs = options.slowQueryMs ?? (Number.isNaN(fromEnv) ? DEFAULT_SLOW_QUERY_MS : fromEnv);
  // Time queries where the caller makes them, so slow-query events carry the caller's request context:
  // Pool.query for single queries, and clients checked out for transactions.
  pool.query = timed(pool.query.bind(pool), slowQueryMs) as typeof pool.query;
  const connect = pool.connect.bind(pool) as (...args: unknown[]) => unknown;
  (pool as { connect: unknown }).connect = (...args: unknown[]) => {
    const result = connect(...args);
    if (args.length > 0 || !(result instanceof Promise)) return result; // Pool.query's own checkout
    return result.then((client: PoolClient) => {
      if (!timedClients.has(client)) {
        timedClients.add(client);
        client.query = timed(client.query.bind(client), slowQueryMs) as typeof client.query;
      }
      return client;
    });
  };
  return drizzle(pool, { schema });
}

const timedClients = new WeakSet<PoolClient>();

/** Wrap a pg `query` function to log any query slower than `slowQueryMs`, with its SQL text but never its parameters. */
function timed(query: (...args: unknown[]) => unknown, slowQueryMs: number) {
  return (...args: unknown[]) => {
    const started = performance.now();
    // Bound to the caller's async context: pg may call back from the connection's own context.
    const done = AsyncResource.bind(() => {
      const durationMs = Math.round(performance.now() - started);
      if (durationMs < slowQueryMs) return;
      const first = args[0];
      const text = typeof first === "string" ? first : (first as { text?: string } | undefined)?.text;
      log.warn("db.query.slow", { durationMs, sql: String(text ?? "").slice(0, 500) });
    });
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
