import { spawn } from "node:child_process";
import { mkdtemp, readFile, writeFile } from "node:fs/promises";
import { request } from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";
import { and, asc, eq, isNotNull, sql } from "drizzle-orm";
import { createDb } from "../src/db/client";
import { artists, newsPosts, pages, photoGalleries, sites, staff, workspaces } from "../src/db/schema";
import { mediaStorage } from "../src/media/storage";
import { seedPerfContent } from "../src/perf/seed-perf";
import { buildUndertonesSite } from "../src/undertones/build-site";

/**
 * The performance benchmark (#148): starts the built app on its own port against DATABASE_URL, with
 * every query logged, then times a fixed list of Site pages and admin screens. For each it reports
 * the median response time, SQL queries per request, HTML bytes and the gzipped JS and CSS the page
 * loads. Run `npm run build` first.
 *
 *   npm run perf -- [--site undertones] [--runs 10] [--out docs/performance.md] [--label "after #149"]   (--out adds the table to the file)
 *   npm run perf -- --seed        (first, on an empty throwaway database: adds Undertones-sized Content)
 */

const { values: args } = parseArgs({
  options: {
    site: { type: "string", default: "undertones" },
    runs: { type: "string", default: "10" },
    port: { type: "string", default: "3100" },
    out: { type: "string" },
    label: { type: "string", default: "" },
    seed: { type: "boolean", default: false },
  },
});
const url = process.env.DATABASE_URL;
if (!url) throw new Error("DATABASE_URL is not set");
const platform = process.env.PLATFORM_DOMAIN ?? "bandcms.localhost";
const runs = Math.max(1, Number(args.runs));
const db = createDb(url);

type Answer = { status: number; body: string; headers: Record<string, string | string[] | undefined> };

function send(host: string, pathname: string, options: { cookie?: string; form?: Record<string, string> } = {}): Promise<Answer> {
  const body = options.form ? new URLSearchParams(options.form).toString() : undefined;
  return new Promise((resolve, reject) => {
    const req = request(
      {
        hostname: "localhost",
        port: Number(args.port),
        path: pathname,
        method: body ? "POST" : "GET",
        headers: {
          host,
          ...(body ? { "content-type": "application/x-www-form-urlencoded", "content-length": String(Buffer.byteLength(body)) } : {}),
          ...(options.cookie ? { cookie: options.cookie } : {}),
        },
      },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => resolve({ status: res.statusCode ?? 0, body: Buffer.concat(chunks).toString("utf8"), headers: res.headers }));
      },
    );
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

async function main() {
  const [site] = await db
    .select({ id: sites.id, artistId: sites.artistId, workspaceId: artists.workspaceId, workspace: workspaces.slug })
    .from(sites)
    .innerJoin(artists, eq(artists.id, sites.artistId))
    .innerJoin(workspaces, eq(workspaces.id, artists.workspaceId))
    .where(eq(sites.subdomain, args.site!));
  if (!site) throw new Error(`No Site with the address ${args.site}`);
  const [owner] = await db
    .select({ id: staff.id, email: staff.email })
    .from(staff)
    .where(and(eq(staff.workspaceId, site.workspaceId), eq(staff.isOwner, true)))
    .orderBy(asc(staff.createdAt))
    .limit(1);
  if (!owner) throw new Error("The Site's Workspace has no owner");

  if (args.seed) {
    await seedPerfContent(db, args.site!);
    await buildUndertonesSite(db, { id: owner.id, workspaceId: site.workspaceId, isOwner: true }, site.id, { storage: mediaStorage() });
    console.log("Seeded Undertones-sized Content and built the Site.");
  }

  const outbox = await mkdtemp(path.join(tmpdir(), "bandcms-perf-"));
  const lines: string[] = [];
  const server = spawn(path.join("node_modules", ".bin", "next"), ["start", "-p", args.port!], {
    env: { ...process.env, SLOW_QUERY_MS: "0", EMAIL_OUTBOX_DIR: outbox, NODE_ENV: "production" },
    stdio: ["ignore", "pipe", "pipe"],
  });
  // Logs go to stdout, warnings (every query, here) to stderr.
  for (const stream of [server.stdout, server.stderr]) stream.on("data", (chunk: Buffer) => lines.push(...chunk.toString("utf8").split("\n")));
  try {
    await waitForServer();
    const cookie = await signIn(site.workspace, owner.email, outbox);
    const results = [];
    for (const target of await targets(site)) {
      results.push(await measure(target, cookie, () => lines.filter((line) => line.includes('"db.query.slow"')).length));
    }
    const table = report(results);
    console.log(table);
    // Each run adds its table, so the file keeps the history of what each change did.
    if (args.out) await writeFile(args.out, `${(await readFile(args.out, "utf8").catch(() => "")).trimEnd()}\n\n${table}`.trimStart());
  } finally {
    server.kill();
    await db.$client.end();
  }
}

async function waitForServer() {
  for (let i = 0; i < 120; i += 1) {
    const ok = await send(`admin.${platform}`, "/").then(() => true, () => false);
    if (ok) return;
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error("The app didn't start: run `npm run build` first");
}

async function signIn(workspace: string, email: string, outbox: string) {
  const admin = `admin.${platform}`;
  await send(admin, `/${workspace}/sign-in/send`, { form: { email } });
  const sent = (await readFile(path.join(outbox, "outbox.jsonl"), "utf8")).trim().split("\n").map((line) => JSON.parse(line) as { to: string; link: string });
  const token = new URL(sent.filter((m) => m.to === email).at(-1)!.link).searchParams.get("token")!;
  const confirmed = await send(admin, `/${workspace}/sign-in/confirm`, { form: { token } });
  const cookie = [confirmed.headers["set-cookie"] ?? []].flat().find((c) => c.startsWith("bandcms_session="));
  if (!cookie) throw new Error("Signing in failed");
  return cookie.split(";")[0];
}

type Target = { name: string; host: string; path: string; admin: boolean };

async function targets(site: { id: string; artistId: string; workspace: string }): Promise<Target[]> {
  const host = `${args.site}.${platform}`;
  const admin = `admin.${platform}`;
  const [post] = await db.select({ slug: newsPosts.slug }).from(newsPosts).where(and(eq(newsPosts.artistId, site.artistId), isNotNull(newsPosts.publishedAt), sql`cardinality(${newsPosts.tags}) = 0`)).limit(1); // Tagged posts may have their own address.
  const [gallery] = await db.select({ slug: photoGalleries.slug }).from(photoGalleries).where(and(eq(photoGalleries.artistId, site.artistId), isNotNull(photoGalleries.publishedAt))).limit(1);
  const [home] = await db.select({ id: pages.id }).from(pages).where(and(eq(pages.siteId, site.id), eq(pages.path, "/")));
  const artistAdmin = `/${site.workspace}/artists/${site.artistId}`;
  const sitePages: [string, string][] = [
    ["Site: home", "/"],
    ["Site: News", "/news"],
    ...(post ? ([["Site: a News post", `/news/${post.slug}`]] as [string, string][]) : []),
    ["Site: Tour dates", "/tour-dates"],
    ["Site: Music", "/music"],
    ["Site: Songs", "/music/songs"],
    ["Site: Photos", "/photos"],
    ...(gallery ? ([["Site: a gallery", `/photos/${gallery.slug}`]] as [string, string][]) : []),
    ["Site: search", "/search?q=derry"],
  ];
  const adminScreens: [string, string][] = [
    ["Admin: News list", `${artistAdmin}/news`],
    ["Admin: News, Needs attention", `${artistAdmin}/news?status=attention`],
    ["Admin: Gigs list", `${artistAdmin}/gigs`],
    ["Admin: Songs list", `${artistAdmin}/songs`],
    ["Admin: Media library", `${artistAdmin}/media`],
    ["Admin: Media, not used", `${artistAdmin}/media?used=no`],
    ["Admin: Site Pages", `/${site.workspace}/sites/${site.id}`],
    ...(home ? ([["Admin: Page builder (home)", `/${site.workspace}/pages/${home.id}`]] as [string, string][]) : []),
  ];
  return [...sitePages.map(([name, p]) => ({ name, host, path: p, admin: false })), ...adminScreens.map(([name, p]) => ({ name, host: admin, path: p, admin: true }))];
}

const assetSizes = new Map<string, number>();

/** The gzipped size of the scripts and stylesheets a page loads from the app (fonts from elsewhere are left out). */
async function assetsOf(host: string, html: string) {
  const urls = [...html.matchAll(/<script[^>]+src="([^"]+)"/g), ...html.matchAll(/<link[^>]+rel="stylesheet"[^>]+href="([^"]+)"/g)]
    .map((m) => m[1].replaceAll("&amp;", "&"))
    .filter((u) => u.startsWith("/"));
  let js = 0;
  let css = 0;
  for (const u of new Set(urls)) {
    if (!assetSizes.has(u)) assetSizes.set(u, gzipSync((await send(host, u)).body).length);
    if (u.endsWith(".css") || u.includes(".css?")) css += assetSizes.get(u)!;
    else js += assetSizes.get(u)!;
  }
  return { js, css };
}

async function measure(target: Target, cookie: string, queriesSoFar: () => number) {
  const ask = () => send(target.host, target.path, target.admin ? { cookie } : {});
  const first = await ask(); // Warm up: compile caches, the pool's connections.
  const times: number[] = [];
  const queries: number[] = [];
  for (let i = 0; i < runs; i += 1) {
    const before = queriesSoFar();
    const started = performance.now();
    await ask();
    times.push(performance.now() - started);
    await new Promise((r) => setTimeout(r, 50)); // Let the server's log lines arrive.
    queries.push(queriesSoFar() - before);
  }
  const median = (list: number[]) => [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)];
  const { js, css } = await assetsOf(target.host, first.body);
  return {
    name: target.name,
    status: first.status,
    ms: Math.round(median(times)),
    queries: median(queries),
    htmlKb: Math.round((Buffer.byteLength(first.body) / 1024) * 10) / 10,
    htmlGzKb: Math.round((gzipSync(first.body).length / 1024) * 10) / 10,
    jsKb: Math.round(js / 1024),
    cssKb: Math.round(css / 1024),
  };
}

function report(rows: Awaited<ReturnType<typeof measure>>[]) {
  const head = `## ${new Date().toISOString().slice(0, 10)}${args.label ? `: ${args.label}` : ""}\n\nMedian of ${runs} requests each, after one warm-up. JS and CSS are gzipped, from the app only.\n\n`;
  const table = [
    "| Page | Status | ms | SQL queries | HTML KB | HTML gz KB | JS gz KB | CSS gz KB |",
    "| --- | --- | --: | --: | --: | --: | --: | --: |",
    ...rows.map((r) => `| ${r.name} | ${r.status} | ${r.ms} | ${r.queries} | ${r.htmlKb} | ${r.htmlGzKb} | ${r.jsKb} | ${r.cssKb} |`),
  ].join("\n");
  return `${head}${table}\n`;
}

await main();
