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

## Sign in to the admin

Each Workspace signs in at its own address, `admin.<PLATFORM_DOMAIN>/<workspace>`. Locally, the seeded Workspace owner is `owner@midnightmango.test`:

1. Open <http://admin.bandcms.localhost:3000/midnight-mango/sign-in> and ask for a link for that address.
2. No email is sent yet: the sign-in link is printed in the terminal running `npm run dev`. Open it and press **Sign in**.

Links work once, for 15 minutes. Sessions last 30 days and belong to one Workspace only.

Workspace owners add Artists from the admin home, and give each Artist one or more Sites. A new Site is live straight away at `<address>.<PLATFORM_DOMAIN>` with an empty home Page.

Owners invite Staff from **Staff and roles**, giving each person a role per Artist: Designer (Pages and Theme) or Editor (Content). The invitation email holds a sign-in link that works for 7 days (printed in the terminal locally). Staff see only the Artists they hold a role on. Managing Artists, Sites and Staff is for owners only, checked on the server; the per-Artist rules in `src/admin/permissions.ts` (`requireOnArtist`) are what the Content, Page and Theme screens call.

## Tests

- `npm test`: unit and integration tests against `TEST_DATABASE_URL` (wiped and rebuilt from the migrations on every run).
- `npm run test:e2e`: requests against a running app (`npm run build && npm start`) on the seeded database. Start the app and run the tests with the same `EMAIL_OUTBOX_DIR` so the sign-in tests can read their links.
- The end-to-end run includes `tests/e2e/accessibility.test.ts`: axe checks (WCAG 2.2 AA, ADR 0006) of every admin screen and a Site Page in Chromium. It needs Playwright's Chromium (`npx playwright install chromium`), or set `PLAYWRIGHT_CHROMIUM_PATH` to a Chromium binary.
- `npm run typecheck`

CI (`.github/workflows/ci.yml`) runs all three on every push.

## Admin UI

Admin screens use shadcn/ui (ADR 0007). Generated shadcn components live in `src/admin/ui` (add more with `npx shadcn@latest add <name>`, then point its `cn` import at `@/admin/ui/utils` and remove the `cn` package the CLI adds); our own admin components live in `src/admin/components`, so shadcn never overwrites them. The theme is the `[data-theme]` block in `app/admin/admin.css`, on the element the admin layout wraps round every screen; portals go inside it (`adminPortalRoot`). Tailwind is scanned and loaded for the admin only, never for band Sites. Every screen must pass the accessibility checks (ADR 0006).

## Pages and Components

Designers (and owners) build a Site's Pages from Components in the admin: **Artists → Pages** next to a Site. Every change is saved to the Page's Draft; **Preview** opens a private link (`<site>/_preview/<token>`, valid 7 days, shareable) and **Publish** makes it live.

Layout Components (**Section**, **Columns**) hold other Components: add them with the **Add a Component to ...** form inside each. Every Site has one **Site frame** (on its Pages screen): the **Header** (navigation that folds into a Menu button on phones, and an optional shop link-out), **Announcement bar** and **Footer** around every Page, where each Page's own Components go in the frame's **Page content**. Until the frame is published, Pages show without it. A shop on the band's existing store is linked from the header's shop link, navigation lines or a **Button**.

Designers add **Site search** to a Page (such as `/search`) and, optionally, a **Search box** that sends visitors there (for example in the Site frame). It searches the Artist's live News posts, Gigs, Releases and galleries (Postgres full-text search with English word forms; visitors' words come in as `?q=`), and links each result to its address on that Site; kinds of Content with no Detail layout on the Site are left out. With an about Page set, the Artist's name, bio or Line-up also match.

The Component library is `src/components/registry.ts`. To add a Component, write its definition (type, name, zod settings schema, defaults, settings fields and renderer; see `src/components/definition.ts` and `rich-text.tsx`) and list it in the registry. The Page builder, validation and rendering need no change.

## Themes and Site CSS

Each Site's Theme (colours, fonts, spacing, corner radius, button style) is edited at **Theme** on its Pages screen, saved as versions and published separately from Pages. How the Site stylesheet is layered, and the `--bc-*` custom properties Components and custom CSS rely on, are in [docs/site-css.md](docs/site-css.md).

## Media library

Each Artist has a media library (open it from **Media library** on the admin home). Uploads are checked by their bytes, not their names; images are stored as resized WebP copies with location data removed, and only those copies are served, at `/_media/<id>/w<width>.webp` on that Artist's Sites. Files are kept in `MEDIA_DIR` (default `.media`, not committed) until cloud storage is set up. A Page with an image can't be published until the image has alt text.

## News and Detail layouts

Editors write News posts from **News** on the admin home. Every change is a Draft until published; publishing with a time to come schedules the post, and it appears by itself when that time arrives (dates are UK time). Designers add the **Paged news list** (page 2 is at `<address>/page/2`) and **Latest news strip** Components to any Page, and give each Site one **News post layout** (on the Site's Pages screen): a Page built from Components, shown for each post at the address its URL pattern gives, such as `/news/{slug}`. List Components share their paging code in `src/components/paging.tsx` and fetch their data through the definition's `load` (see `src/components/definition.ts`); later Content types follow the same pattern.

## Gigs

Editors add Gigs from **Gigs** on the admin home, with date, venue, tickets, support acts and set list; like News posts they are Drafts until published. Designers add the **Upcoming gig list**, **Next gig banner**, **Paged gig archive** (visitors filter it by year and venue, as `?year=1979&venue=ulster`, kept on page links) and **On this day** Components, and a **Gig layout** per Site that shows each Gig at its URL pattern, such as `/gigs/{slug}`.

## Releases

Editors add Releases from **Releases** on the admin home: title, kind, release date, label, artwork, a tracklist with lengths and lyrics (reordered by dragging, or with Move up and Move down), streaming and buy links, smart link, pre-save link, story, credits and personnel. Designers add the **Discography grid** (one kind, grouped by kind, or filtered by visitors as `?type=single`), **Latest release banner** and **Streaming links** Components, and a **Release layout** per Site, such as `/releases/{slug}`. Listen buttons use the smart link where set; before a Release's date they become Pre-save.

## Photo galleries

Editors start a Photo gallery from **Photo galleries** on the admin home, then add photos from the media library, put them in order (drag, or Move up and Move down) and give each a caption and credit. Every photo needs alt text before the gallery can be published. Designers add the **Photo gallery** Component (grid, masonry or carousel, with a lightbox: each thumbnail links to its large image, and with JavaScript opens it in a modal dialog; it shows a chosen gallery, or on a **Photo gallery layout** the gallery at that address, such as `/photos/{slug}`) and the paged **Photo gallery list** with covers and photo counts.

## Video galleries

Editors start a Video gallery from **Video galleries** on the admin home, then paste YouTube or Vimeo links (one per line) or tick uploaded videos from the media library, put them in order and give each a title and description. Uploaded videos need captions before the gallery can be published: upload a WebVTT (`.vtt`) file to the media library and choose it for the video. Designers add the **Video gallery** Component (a list or grid of players: YouTube's privacy-enhanced player, Vimeo with Do Not Track, or the browser's own player for uploads; a chosen gallery, or on a **Video gallery layout** the gallery at that address, such as `/videos/{slug}`) and the paged **Video gallery list** with covers, dates and descriptions.

## Artist profile, Line-up and press

Editors fill in the **Profile** (short and long bio, genre, logo, hero images, social and supporter links, and the press kit: press photos, tech rider, booking contact), the **Line-up** (members with role, photo and bio, current or past, put in order by dragging or Move up and Move down) and **Press quotes**. These are live on every Site as soon as they are saved, and their images need alt text first. Designers show them with the **Artist hero**, **Artist bio**, **Line-up**, **Press quotes** and **Artist links** Components; an **EPK** is a Page that adds **Press photos**, **Tech rider** and **Booking contact**.

## Platform admin

Band CMS's own admin across every Workspace is at `platform.<PLATFORM_DOMAIN>` (locally <http://platform.bandcms.localhost:3000>). Create the first Platform owner with `npm run platform:add-owner -- you@example.com "Your Name"`, ask for a link at `/sign-in` (printed in the terminal locally), then set up a passkey or authenticator app. Sessions last 8 hours. See `docs/platform-admin.md`.

## Get help

Every admin screen links to **Get help** (`src/support/help.ts`): a Staff member's question, emailed to `SUPPORT_EMAIL` with their Workspace, the Site they pick (pre-chosen from the screen they came from), its Plan and a link to that screen; replies go to the Staff member. Requests about a Site on a Plan in `PRIORITY_PLANS` (Pro) say PRIORITY in the subject and promise a reply within 1 working day; others within 3. Each request is kept in `help_requests` (so a failed email loses nothing), and each Staff member may send 5 an hour.

## Logs and errors

The server logs one JSON event per line, each tagged with a request id (also returned as `x-request-id`) and the Workspace, Artist and Site involved. Event names, fields and settings (`LOG_LEVEL`, `SLOW_QUERY_MS`, `SENTRY_DSN`) are in `docs/logging.md`. Without `SENTRY_DSN`, errors are only logged and nothing leaves your machine.

## Database changes

Edit `src/db/schema.ts`, then `npm run db:generate` to write a new migration into `drizzle/`, and `npm run db:migrate` to apply it.
