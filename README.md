# band-cms

Content management and site creation for band websites. See `CONTEXT.md` for the domain language and `docs/adr/` for decisions.

## Run it locally

Needs Node.js 22+ and PostgreSQL 16.

1. **Postgres.** Either `docker compose up -d` (creates both databases), or install PostgreSQL yourself and run:

   ```sql
   CREATE USER bandcms WITH PASSWORD 'bandcms' CREATEDB;
   CREATE DATABASE bandcms OWNER bandcms;
   CREATE DATABASE bandcms_test OWNER bandcms;
   ```

2. **Install, set up the database, start:**

   ```sh
   cp .env.example .env
   npm install
   npm run db:migrate
   npm run db:seed
   npm run dev
   ```

3. Open <http://undertones.bandcms.localhost:3000>. Each Site answers at `<subdomain>.<PLATFORM_DOMAIN>`; any other host gets a not-found page. Chrome, Edge and Firefox send `*.localhost` to your own machine without any hosts-file changes.

## Tests

- `npm test`: unit and integration tests against `TEST_DATABASE_URL` (wiped and rebuilt from the migrations on every run).
- `npm run test:e2e`: requests against a running app (`npm run build && npm start`) on the seeded database.
- `npm run typecheck`

CI (`.github/workflows/ci.yml`) runs all three on every push.

## Database changes

Edit `src/db/schema.ts`, then `npm run db:generate` to write a new migration into `drizzle/`, and `npm run db:migrate` to apply it.
