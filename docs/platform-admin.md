# Platform admin

The admin where Band CMS's own people (Platform staff) look after every Workspace (CONTEXT.md, Platform section; ADRs 0012 and 0013). Parent issue #266.

## Address and isolation

- It answers at `platform.<PLATFORM_DOMAIN>` only. `proxy.ts` sends that host to `app/platform` (`internalPath` in `src/routing/route-request.ts`), as it sends `admin.` to `app/admin` and every other host to `app/site`. Neither admin can reach the other's routes, and `platform` is a reserved Site address.
- Its session cookie, `bandcms_platform_session`, has its own name and no Domain attribute, so it stays on the Platform admin's host. A Workspace's `bandcms_session` never arrives there, and Platform staff accounts (`platform_staff`) share nothing with Workspace Staff.

## Signing in

`src/platform/sign-in.ts`.

1. **Emailed link** (`/sign-in`): 15 minutes, once, at most 5 an hour per address. Using it (`/sign-in/verify` → `/sign-in/confirm`) starts a session at the `second-step` stage, good for 15 minutes and for nothing but the second step.
2. **Second step** (`/sign-in/second-step`):
   - First time, with no second step yet: make a **passkey** (WebAuthn via `@simplewebauthn`, user verification required, bound to the Platform admin's host) or set up an **authenticator app** (TOTP, RFC 6238: SHA-1, 6 digits, 30 s; `src/platform/totp.ts`). The app's secret is shown as a QR code and as text, kept encrypted on the half-finished session until its first code works, then on the account (`totp_secret`, under `SECRETS_KEY`).
   - After that: the passkey or a code. A code is never accepted twice (`totp_last_step`). Five wrong codes end the half-finished sign-in.
   - Only someone with no second step may set one up, so the link alone can never add a way in.
3. Passing the second step replaces the session with a `signed-in` one under a **new token**, ending **8 hours** later whatever happens.

Lost a phone or passkey? A Platform owner resets that person's second step (Platform staff → their name): their sessions end, and they set up a new one with their next link.

## People

- `npm run platform:add-owner -- <email> [name]` creates the first Platform owner at deploy.
- After that, Platform owners add Platform staff (**Platform staff** screen; the new person is emailed a link), change roles, reset second steps and remove people. Nobody can remove themselves or change their own role, so there is always a Platform owner.
- **Platform owner**: everything. **Platform support**: Workspaces, help requests and View as; no money, suspending or business numbers. Screens for owners only call `requirePlatformOwnerScreen` (support see not-found); posted forms pass `ownerOnly` to `handlePlatformForm` (403).

## Shell

`src/platform/shell/`: the customer admin's Studio shell (`ShellFrame`, docs/admin-ui.md) with a "Band CMS / Platform" mark, its own navigation (`platformNav`, by role) and the same staff menu (theme, sign out). `app/platform/layout.tsx` sets `data-accent="platform"`, which swaps the accent tokens in `app/admin/admin.css` for deep purple (`#6d28d9` light, `#a78bfa` dark), keeping the same contrast. `tests/e2e/platform-admin.test.ts` runs axe on its screens in light and dark.

## Platform log

`src/platform/platform-log.ts`, table `platform_log` (#268).

- Every Platform admin change calls `recordPlatformChange` **inside the transaction that makes it**, so a change and its entry stand or fall together. An entry has who (Platform staff, or a named script or job), when, the kind (`PLATFORM_LOG_KINDS`, which the log's filter lists), a summary for Platform staff, details, and the reason where one was asked for.
- An entry about a Workspace copies the Workspace's id and name (not a foreign key), so it outlives the Workspace. `ownerSummary` is what that Workspace's owners are told in plain words ("Band CMS made Undertones free until 10 Dec 2027"); entries without it are for Platform staff only.
- Append-only: database triggers refuse any update, any delete of an entry less than 6 years old, and TRUNCATE (the test database lifts that one between tests, in `tests/db.ts`). `at` is always the database's own time.
- **Platform log** screen (`/log`, both roles): the admin's standard `FilterBar` and `ListPager` (both take `workspace={null}` in the Platform admin, where the path is the whole address and the page size is fixed at 25) with filters for Workspace, who made the change (anyone in the log, removed people too) and kind (`platformLogFilterSpec`). `PlatformLogTable` shows the same on a Workspace's detail page.
- Workspace owners see their entries under **Changes by Band CMS** (`/<workspace>/band-cms-changes`, owners only).

## Workspaces

`src/platform/workspaces.ts` (#269), both roles.

- **Workspaces** (`/workspaces`): every Workspace with its status (`workspaceStatus`: Active, or Suspended / Closed from `workspaces.suspended_at` / `closed_at`), Sites by Plan, free Sites and monthly bill (ex-VAT, from `quote` for its billed Sites; "Custom price" past the priced limit). The filter bar searches Workspace names and addresses, Artists, Site names and addresses and Staff emails, and filters by status and by having a Site on a Plan; 25 a page.
- **A Workspace** (`/workspaces/<id>`): its Artists and Sites (address, Plan, free until), billing (bill, interval, payment details, Stripe status and a link to the Stripe customer), AI creator use (bought, given, free builds left, step packs, steps this month), Staff and roles, the 10 latest help requests, and its latest 20 Platform log entries (link to the rest). The breadcrumb ends with the Workspace's name (`platformPathItem`).

## New Workspaces

`src/platform/workspace-invitations.ts` (#270), Platform owners only. Customers join by invitation; public sign-up is designed for later and switched off.

- **New Workspace** (`/workspaces/new`): name, admin address (`admin.<PLATFORM_DOMAIN>/<slug>`; letters, numbers and hyphens, a few reserved) and the first owner's name and email. The owner gets the usual Staff invitation email (7-day sign-in link, "Band CMS" as the inviter) and lands in their new Workspace. The email is sent inside the transaction, so a failed send leaves nothing behind.
- A Workspace's page lists **owner invitations** not yet used (an owner whose sign-in links have never been used): **Send again** (a new 7-day link) or **Cancel invitation** (the account goes, so its links stop working), and a form to invite another owner. All logged; owners see creation, invitations and cancellations under Changes by Band CMS.
- **30 days to pay**: an invited Workspace has `payment_due_by` 30 days after it was made. While it has billed Sites (not every Site free) and no payment details, its owners see "N days left to add payment details" over every admin screen (`paymentDue`, `src/billing/payment-due.ts`). What happens when the time is up comes with Suspended Workspaces (#273).

## Free periods and Plans for Sites

`src/platform/site-billing.ts` (#271), Platform owners only. This replaces the old `billing:free-site` script.

- **A Site** (`/workspaces/<id>/sites/<siteId>`, linked from the Workspace's Artists and Sites table): set its Plan and a "free until" date (UK midnight; empty = billed as usual), always with a reason the Workspace's owners see.
- On a Plus or Pro Site the screen lists what moving to Standard stops (`stopsOnStandard`, as on the owner's own Move to Standard screen), and choosing Standard needs its tick box. Plus features start or stop as they do on the owner's Billing screen (`changePlusFeatures`); nothing is deleted. The Site is changed under a row lock, so a Plan the owner changes meanwhile isn't overwritten unseen.
- A refused save keeps the Plan and date typed (`handlePlatformForm`'s `keep`), but not the reason, which stays out of addresses. Saving with nothing changed logs nothing.
- Each change is one Platform log entry (`site.billing_changed`, with the reason), shown to owners as, for example, "Band CMS made Undertones free until 10 December 2027 and put it on Pro (was Standard)". Stripe is then brought in step (`syncBillingAfterChange`).
- Pilot: give the pilot Sites Pro free for a year here instead of the script.

## Free AI builds

`src/platform/free-builds.ts` (#272), Platform owners only. This replaces the old `billing:free-creators` script.

- On a Workspace's page, the AI site creator card shows the free builds left and a **Give free builds** form (1 to 20 at once, with a reason). They add to what the Workspace has; its owners use each on a Site of their choosing instead of paying for the creator.
- Logged as `workspace.free_builds_given`; owners see, for example, "Band CMS gave you 2 free builds of the AI site creator, to use on Sites of your choosing (2 left)".
- Pilot: give Midnight Mango its 2 free builds here, unless the old script already did (check "Free builds left" first).

## Suspended Workspaces

`src/billing/standing.ts` and `src/routing/workspace-availability.ts` (#273). CONTEXT.md: Suspended Workspace.

- **By itself** (`checkStanding`): a Workspace with billed Sites is Suspended (`suspended_for = 'payment'`) when Stripe's status is `unpaid` or `canceled` (the retries ended, or the owner cancelled), or when an invited Workspace's `payment_due_by` has passed with no payment details. Checked on every Stripe subscription event and in the daily `/_jobs/billing-sync` run (`checkAllStanding`), which email the owners both ways; both are logged as Billing. Paying lifts it at once; so does every Site going free (checked after every Site billing change, which only ever lifts). Stripe events older than the status we hold (`billing_accounts.status_at`) are ignored, since Stripe may deliver them out of order.
- **While a payment fails** (Stripe `past_due`): owners are emailed once and see a banner over every admin screen until it is paid or the retries end. In Stripe's settings, set "if all retries for a payment fail" to **mark the subscription as unpaid** (cancelling works too, but the owner must then start a new Checkout).
- **By hand** (Workspace page, Platform owners): Suspend or Lift, with a reason owners see. A suspension by hand (`by-hand`) isn't lifted by paying. On a Workspace suspended for non-payment, "Keep suspended by hand" turns it into one. Lifting a non-payment suspension while money is still owed lasts until the next daily check.
- **What it stops**, in `proxy.ts`, so every route is covered:
  - Its Sites answer every address with a plain "This site is temporarily unavailable" page (503, `noindex`, nothing about money).
  - Its admin refuses every change (403 page with a link to Billing) except signing in and out, Billing, Get help, screen preferences, Artist and Fan exports and deleting a Fan on request. So nothing can be published or saved; reading works.
  - Everyone sees a banner saying so; owners get the Billing link.
  - For Sites the proxy remembers each answer for 10 seconds, so a change can take that long to show there; the admin looks every time.
- Nothing is deleted.

## Closed Workspaces

`src/billing/closing.ts` and `src/platform/closed-workspaces.ts` (#274). CONTEXT.md: Closed Workspace.

- **An owner closes theirs** at the foot of Billing ("Close this Workspace", then type its name). **A Platform owner closes one** on its page, with a reason and a tick box. A Workspace Suspended for non-payment is **closed by itself** after 6 months: owners are warned at 5 months and a week before (`closing_warnings`).
- Closing sets `closed_at` and clears any suspension. Its Sites go offline at once (the same 503 page). Its admin answers every address but sign-out with "This Workspace is closed" (JSON for the admin's fetches). Stripe stops the subscription at the end of the period paid for, or at once when closed for non-payment (`endSubscription`); the daily run asks again for every Closed Workspace in case that failed, and `syncAllBilling` leaves Closed Workspaces' bills alone. Owners are emailed the day everything will be deleted (and a Platform owner's reason).
- **For 90 days** a Platform owner can **reopen** it with a reason: Stripe carries on, its Sites come back, and if nothing pays it is Suspended again. They can also **download each Artist's export** for the customer: closed Workspaces only, with a reason; logged, and the owners are emailed (ADR 0013).
- **After 90 days** the daily `/_jobs/billing-sync` run (`closeAndDeleteDue`) ends any subscription still running (a yearly one can outlast 90 days), deletes the Workspace and everything in it (database cascades, Fans included), then its files: media under each Artist and the AI creator's brief images and reference shots under each design session. One Workspace failing doesn't stop the rest. Its Platform log entries stay, as the log is kept 6 years, and a `workspace.deleted` entry is added.

## Support access and View as

`src/platform/support-access.ts` and `src/platform/view-as.ts` (#275, ADR 0013). CONTEXT.md: Support access, View as.

- **Support access**: a Workspace owner gives it on Get help, with the tick box under the question or the Support access card's button, for 7 days (`support_access`, one row per Workspace; giving again renews). They can withdraw it there at once, which also ends any View as that relied on it. Both are on the Platform log and the owners' Changes by Band CMS.
- **View as** (Workspace page, both Platform roles): with Support access, "View as an owner" starts a 60-minute, read-only look at the Workspace's admin as its first owner sees it. Without it, only a Platform owner can, in an emergency, with a reason; the owners are emailed at once. Every start is logged where owners see it.
- **How it works**: the Platform admin makes a `view_as_sessions` row and sends the browser to `admin.<domain>/<slug>/view-as?token=…`, a one-time hand-over that works for a minute. It swaps that for the `bandcms_view_as` cookie, on the Workspace's admin path only (Platform and Workspace cookies never cross hosts). While that cookie is sent, `requireStaff` shows the admin as the owner with a fixed purple banner ("Viewing … as an owner, read-only", Exit View as), and the proxy refuses every request that isn't a read (403, JSON for the admin's fetches) except `view-as/exit`; form handlers refuse too. Signing out is refused as well: Exit is the way out. A View as that has timed out, lost its Support access or whose Workspace closed lands on `view-as/ended`, which clears the cookie and goes back to the Platform admin.

## Help requests

`src/support/help-inbox.ts` (#276). Get help (`src/support/help.ts`) keeps each request and emails it to SUPPORT_EMAIL with a link to it here.

- **Inbox** (`/help-requests`, both roles): every Workspace's requests, New, Waiting on customer or Closed. Usual order: New first, Pro (priority support) first within them, then who has waited longest (`awaiting_since`). A reply is due 1 working day (Pro) or 3 after the customer started waiting (Monday to Friday; UK bank holidays aren't counted out); past it shows Overdue. Filters: status, priority, search over the message, Workspace and Staff name or email. Due times count in UTC.
- **Replying** (`/help-requests/<id>`): the reply is emailed to whoever asked ("Send and wait for the customer", or "Send and close"), after it is kept; if the email fails the reply is taken back out, so a reply that can't be emailed isn't kept. Its reply-to is SUPPORT_EMAIL tagged with the request's `reply_key` (`support+<key>@…`). If whoever asked is no longer Staff, the reply is kept but not emailed. "Close without replying" and "Open again" change the status only.
- **Email replies come back** through `/_email/inbound` on the admin host: the inbound-email service posts JSON `{ from, to, subject, text }` with `Authorization: Bearer <INBOUND_EMAIL_SECRET>`. The tag in a `to` address finds the request; only its own Staff member or a Workspace owner may add to it; quoted earlier text is cut off. The request becomes New again and support is emailed. Choosing the service (and mapping its payload to this shape) waits for hosting; it must reject mail that fails DMARC, since the sender check trusts `From`.
- **Customers** see their own requests at the foot of Get help (owners see the whole Workspace's), each with the conversation at `/<slug>/help/requests/<id>`, where they can answer too.
- Replies are conversation, not changes, so they aren't on the Platform log; closing or opening a request again is (`help_request.closed`, `help_request.reopened`). Requests from before the inbox start Closed.

## AI spend

`src/platform/ai-spend.ts` (#277). Platform owners only.

- **Kept per call**: `askLogged` (src/ai/design-sessions.ts) records every model call the AI site creator makes in `ai_calls`, under its Design session's Site and Workspace: model, tokens and cost (millionths of a dollar, from `costEstimateUsd`'s price list; null for a model it doesn't know). Recording never fails the call.
- **AI spend** (`/ai-spend`, month picker): the month's total in dollars (and about how much in pounds, at a fixed `USD_TO_GBP`), AI income, and the budget; then each Workspace and its Sites, biggest spend first, beside what they paid for AI that month: creator purchases and step packs paid (by `active_from`), and each billed Pro Site's AI share (Pro's price over Plus's, for Sites on Pro now and made before the month ended, in Workspaces not closed before it began). Plan history isn't kept, so past months use today's Plans. Calls to a model the price list doesn't know are counted on screen but cost nothing in the totals. Given builds and packs bring in nothing. Rows that cost more than they bring in are marked.
- **Budget**: a whole number of dollars in `platform_settings` (one row). After each call, if the month's spend has passed 80% or 100% of it, every Platform owner is emailed, once each a month (only the 100% one when a single call passes both) (`ai_budget_warned_month`/`_percent`, claimed by compare-and-set). Setting a different budget lets this month warn again. Nothing stops by itself.
- **Pause**: for one Workspace (its page, `workspaces.ai_paused_at`) or for everyone (`platform_settings.ai_paused_at`), with a reason; logged, and a Workspace's owners see theirs. While paused, starting a brief, answering a reference site, mixing and every step are refused ("ai-paused"; steps show as paused on the Design with AI screen, `StepPause` "platform"). `askLogged` checks again before every model call, so a pause also stops retries and fix-ups of work already running (a step stopped this way shows as failed). Building from a direction already made doesn't call the model and still works.

## Business numbers

`src/platform/business-numbers.ts` (#278), at `/business`. Platform owners only. Ex-VAT, from Band CMS's own records, with links to Stripe's invoices and payouts.

- **MRR now** (`currentMrr`): every open, unsuspended Workspace whose Stripe status is active, trialing or past_due, priced by `quote` at its own volume discount for its billed Sites (yearly bills as a twelfth). Workspaces past the priced limit are on a custom price: shown apart, not added.
- **MRR history**: the daily `/_jobs/billing-sync` run keeps the month's MRR in `mrr_snapshots` (`snapshotMrr`; the month's last run wins; a failed snapshot is logged and doesn't fail the run). The screen shows the last 12 months as they stood at their ends ("Not recorded" before the first run), with this month live. A table with bars; the numbers are in the table.
- **Billed Sites by Plan** in every open Workspace, paying yet or not; **free Sites** with their end dates, those ending within 30 days marked.
- **Workspaces** made, Suspended and Closed this month (suspensions and closes counted from the Platform log, so ones since lifted or reopened still count).
- **One-off income** this month: AI creator purchases and step packs paid (given ones bring in nothing). **AI spend** this month against that one-off income (and against AI income with Pro's AI share, as on AI spend).
