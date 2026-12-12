# Performance

`npm run perf` (scripts/perf.ts, #148) times a fixed list of Site pages and admin screens against the built app (`npm run build` first) and the database in `DATABASE_URL`. For each it reports the median response time, the SQL queries per request, the HTML size, and the gzipped JS and CSS from the app.

- On a throwaway database whose name ends in `_perf` (such as `bandcms_perf`, migrated and seeded with `npm run db:seed`), run `npm run perf -- --seed` once. This adds Undertones-sized Content (`src/perf/seed-perf.ts`: 600 photos, 300 News posts, 1,000 Gigs, 40 Releases, 110 Songs, 30 photo galleries, 10 video galleries) and builds the Undertones Site.
- With the migrated Undertones database on the laptop, run it without `--seed` for real numbers.
- `--out docs/performance.md --label "…"` adds the table to this file. Each performance change adds its table in its PR, so the file keeps the history and the last table is the latest.
- Queries are counted from `db.query.slow`, which every query logs while the benchmark sets `SLOW_QUERY_MS=0`. Up to #149, Site CSS was in the page, so its CSS column shows 0.

Numbers from a laptop or a cloud container are only comparable with others from the same machine.

## 2026-12-12: baseline before #149-#157 (synthetic Undertones-sized data)

Median of 10 requests each, after one warm-up. JS and CSS are gzipped, from the app only.

| Page | Status | ms | SQL queries | HTML KB | HTML gz KB | JS gz KB | CSS gz KB |
| --- | --- | --: | --: | --: | --: | --: | --: |
| Site: home | 200 | 36 | 40 | 393 | 58.5 | 177 | 0 |
| Site: News | 200 | 27 | 42 | 362.1 | 54.2 | 177 | 0 |
| Site: a News post | 200 | 23 | 42 | 346.3 | 53.4 | 177 | 0 |
| Site: Tour dates | 200 | 31 | 48 | 407 | 59 | 177 | 0 |
| Site: Music | 200 | 26 | 40 | 409.4 | 60.1 | 177 | 0 |
| Site: Songs | 200 | 22 | 44 | 510.6 | 63.3 | 177 | 0 |
| Site: Photos | 200 | 26 | 42 | 478.8 | 66.5 | 177 | 0 |
| Site: a gallery | 200 | 18 | 42 | 385.4 | 56.7 | 177 | 0 |
| Site: search | 200 | 302 | 38 | 439.1 | 58.4 | 177 | 0 |
| Admin: News list | 200 | 25 | 12 | 181.4 | 20.3 | 200 | 10 |
| Admin: News, Needs attention | 200 | 26 | 12 | 91.5 | 14.2 | 200 | 10 |
| Admin: Gigs list | 200 | 21 | 11 | 181.2 | 19.4 | 192 | 10 |
| Admin: Songs list | 200 | 20 | 11 | 174.2 | 18.9 | 192 | 10 |
| Admin: Media library | 200 | 26 | 15 | 298.9 | 24.6 | 342 | 10 |
| Admin: Media, not used | 200 | 1873 | 14 | 106.3 | 15.5 | 342 | 10 |
| Admin: Site Pages | 200 | 27 | 20 | 157.5 | 18.6 | 202 | 10 |
| Admin: Page builder (home) | 200 | 26 | 21 | 187.6 | 24.8 | 344 | 10 |

## 2026-12-12: after #149

Median of 10 requests each, after one warm-up. JS and CSS are gzipped, from the app only.

| Page | Status | ms | SQL queries | HTML KB | HTML gz KB | JS gz KB | CSS gz KB |
| --- | --- | --: | --: | --: | --: | --: | --: |
| Site: home | 200 | 37 | 44 | 77.8 | 10.1 | 177 | 16 |
| Site: News | 200 | 24 | 46 | 47 | 6.4 | 177 | 16 |
| Site: a News post | 200 | 20 | 46 | 31.2 | 4.9 | 177 | 16 |
| Site: Tour dates | 200 | 29 | 52 | 91.8 | 10.7 | 177 | 16 |
| Site: Music | 200 | 26 | 44 | 94.3 | 12.7 | 177 | 16 |
| Site: Songs | 200 | 23 | 48 | 195.4 | 15.5 | 177 | 16 |
| Site: Photos | 200 | 27 | 46 | 163.6 | 17.7 | 177 | 16 |
| Site: a gallery | 200 | 19 | 46 | 70.3 | 8.4 | 177 | 16 |
| Site: search | 200 | 306 | 42 | 123.9 | 10.1 | 177 | 16 |
| Admin: News list | 200 | 19 | 12 | 181.4 | 20.3 | 200 | 10 |
| Admin: News, Needs attention | 200 | 20 | 12 | 91.5 | 14.2 | 200 | 10 |
| Admin: Gigs list | 200 | 19 | 11 | 181.2 | 19.4 | 192 | 10 |
| Admin: Songs list | 200 | 18 | 11 | 174.2 | 18.9 | 192 | 10 |
| Admin: Media library | 200 | 25 | 15 | 298.9 | 24.6 | 342 | 10 |
| Admin: Media, not used | 200 | 1835 | 14 | 106.3 | 15.5 | 342 | 10 |
| Admin: Site Pages | 200 | 18 | 20 | 157.5 | 18.6 | 202 | 10 |
| Admin: Page builder (home) | 200 | 17 | 21 | 187.6 | 24.8 | 344 | 10 |

## 2026-12-12: after #150

The benchmark database holds one Artist, so Postgres reads its small tables whole either way and times barely move: the indexes matter once many Artists share the database. With sequential scans turned off (`enable_seqscan = off` and `auto_explain` on `bandcms_perf`), every query in this run found an index. `src/db/indexes.test.ts` keeps every column that ties a row to its owner indexed. Four fewer queries per Site page come from #149's review (the Theme was loaded twice).

Median of 10 requests each, after one warm-up. JS and CSS are gzipped, from the app only.

| Page | Status | ms | SQL queries | HTML KB | HTML gz KB | JS gz KB | CSS gz KB |
| --- | --- | --: | --: | --: | --: | --: | --: |
| Site: home | 200 | 33 | 40 | 77.8 | 10.1 | 177 | 16 |
| Site: News | 200 | 21 | 42 | 47 | 6.4 | 177 | 16 |
| Site: a News post | 200 | 18 | 42 | 31.2 | 4.9 | 177 | 16 |
| Site: Tour dates | 200 | 29 | 48 | 91.8 | 11.7 | 177 | 16 |
| Site: Music | 200 | 27 | 40 | 94.2 | 11.6 | 177 | 16 |
| Site: Songs | 200 | 24 | 44 | 195.4 | 15.5 | 177 | 16 |
| Site: Photos | 200 | 25 | 42 | 163.6 | 17.7 | 177 | 16 |
| Site: a gallery | 200 | 20 | 42 | 70.3 | 7.4 | 177 | 16 |
| Site: search | 200 | 307 | 38 | 123.9 | 10.1 | 177 | 16 |
| Admin: News list | 200 | 20 | 12 | 181.4 | 20.3 | 200 | 10 |
| Admin: News, Needs attention | 200 | 22 | 12 | 91.5 | 14.2 | 200 | 10 |
| Admin: Gigs list | 200 | 19 | 11 | 181.2 | 19.4 | 192 | 10 |
| Admin: Songs list | 200 | 18 | 11 | 174.2 | 18.9 | 192 | 10 |
| Admin: Media library | 200 | 25 | 15 | 298.9 | 24.6 | 342 | 10 |
| Admin: Media, not used | 200 | 1877 | 14 | 106.3 | 15.5 | 342 | 10 |
| Admin: Site Pages | 200 | 24 | 20 | 157.5 | 18.6 | 202 | 10 |
| Admin: Page builder (home) | 200 | 22 | 21 | 187.6 | 24.8 | 344 | 10 |
