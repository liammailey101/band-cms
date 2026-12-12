# Admin UI

The admin is built from shadcn/ui components (ADR 0007) with one theme, "Studio" (issue #58). Band Sites never load any of it: they use plain layered CSS (docs/site-css.md).

## Theme

- Tokens live in `app/admin/admin.css` as shadcn CSS variables: light values on `:root`, dark ones under `[data-theme="dark"]`, and under `[data-theme="system"]` when the device prefers dark. Tailwind's `dark:` variant follows the same rule.
- Studio adds four tokens of its own: `--primary-hover`, `--success`, `--warning` / `--warning-surface` and `--destructive-foreground`.
- Use the tokens, never fixed colours. Badges have `success` (live), `warning` (unpublished changes) and `muted` (draft) variants. Buttons have a solid `destructive` variant for the confirming step and `destructive-outline` before it.
- Fonts are Inter (UI) and Inter Tight (headings, via `--font-display`). They are self-hosted from `@fontsource-variable`, so no font service sees admin visitors.
- Every text pair meets WCAG AA. Form borders (`--input`) and the focus ring meet 3:1. The axe checks in `tests/e2e/accessibility.test.ts` run in light mode, dark mode by choice, and dark mode from the device.

## Light, Dark or System

Each browser chooses in the staff menu at the foot of the sidebar. The choice is kept in the `bc-admin-theme` cookie (`light`, `dark`, or `system`, the default), so the server renders the right theme with no flash. See `src/admin/theme-preference.ts`.

## App shell

`src/admin/shell/` wraps every signed-in screen.

- **Sidebar** (248px): the Workspace mark, the Artist switcher, the navigation and the staff menu.
  - Navigation groups are Overview; Site (Pages, Theme, Redirects, Privacy and cookies, Media library), Content, Fan club (Fans, Fan stories, Presale codes, Mailing list) and Inbox (Enquiries) for the current Artist; and Workspace (Approvals, Staff and roles, Billing for owners). Each Staff member sees only what their role allows.
  - `adminNav` in `admin-nav.ts` decides what each role sees and which item is current.
- **Top bar** (56px): the breadcrumb, ending with the Page or Content item's name on its screens (`pathItem` in `admin-nav.ts`), and the search field (Pages and Content the Staff member may open; `src/admin/search/admin-search.ts`, results at `/<workspace>/search`). Below 640px the field is a Search link.
- **Main**: up to 1180px wide.

The current Artist comes from the requested path: an Artist, Site or Page in the URL, or the Staff member's only Artist. `proxy.ts` passes that path to layouts in the `x-bc-requested-path` header. Below 1024px the sidebar opens over the page from the Menu button.

## Page builder

Two panes (issue #60): the Component list, and a ~340px settings panel (sticky from 1024px; below it, it follows the list).

- Each Component is a card: drag handle, 36px icon tile (`component-cards.ts`), its numbered name (a link that chooses it), a one-line summary and a More actions menu (Move up, Move down, Remove). Layout Components list their slots' cards below, indented.
- The chosen Component (`?component=<id>`) has a 1px `--primary` border and a 3px `--primary` ring at 14%. The panel's tabs are links: Component, and Page settings (`?tab=page`). Saving says "Saved to Draft just now".
- Dragging a handle posts the card's new place to its move action (`sortable-components.tsx`); Move up and Move down stay in More actions for keyboard users (WCAG 2.1.1, 2.5.7).

## Lists

Every admin list pages in the database (`fetchPage` and `limited` in `src/db/paging.ts`: a count, then only that page's rows) and ends with the shared `ListPager` (`src/admin/components/list-pager.tsx`): "Showing 26–50 of 312 gigs", page links with `aria-current="page"`, and a Rows per page form. A page number past the end shows the last page.

Rows per page is remembered per list, per Staff member, on their account (`staff.list_page_sizes`, `src/admin/list-page-sizes.ts`): tables offer 10/25/50/100 (25 to start), picture grids 24/48/96 (48). A new list adds its name to `ADMIN_LISTS` and reads its page with `pageRequestFor`. Two lists on one screen give the second its own `pageParam`. Ordered lists edited by dragging (the Line-up, gallery order screens) stay on one page.

Every list has the same filter bar over it (`FilterBar`, `src/admin/components/filter-bar.tsx`). In order, it holds a search (`q`), Status (on Content: All, Live, Draft, Unpublished changes, Waiting for approval, and News adds Scheduled; Pages and fan stories have their own), the list's own filters, Sort, then a chip for each filter in use (each takes that filter away) and "Clear all". A polite status line says how many match. Each list's bar is declared in `LIST_FILTERS` (`src/admin/lists/list-specs.ts`). `readListFilter` reads the address, keeping only the settings the list has with values it knows, and leaves out "All" and the list's usual sort (its first: newest first on Content, media, Fans and the other lists of things added over time; A to Z for Artists, Owners first for Staff, by address for Pages, oldest first for the Approval queue). The screen passes the result to the list function (`filter`) and to `ListPager` (`query`). Content list SQL (status, search, year, sort, read from each item's Draft where it has one) is in `src/content/content-list.ts`. Searches use `searchWhere` (`src/db/like.ts`). Lists that are not Content (Artists, Staff, Pages, media, Fans, press quotes, presale codes, enquiries, fan stories, the Approval queue) take the same `filter` and sort in their own list functions. A screen with a second list passes that list's page setting to the bar as `keep`. The small lists inside other screens (recent imports, saved themes, fan data requests, fan stories waiting for Approval) only page; while the Approval queue is filtered, its fan stories are hidden, so nothing below the bar looks filtered when it isn't. Without JavaScript the bar is a GET form with an Apply button. With it, menus apply as they change (one step for Back each), the search applies as typing pauses (no extra Back steps), and the fields follow chips, Clear all and Back. Changing anything goes back to page 1.

Content lists (News, Gigs, Releases, photo and video galleries, Songs), the media library and Fans have a tick box on each row, "Select all on this page" and a bar of actions for the ticked rows (`src/admin/components/bulk-select.tsx`, `bulk-panels.tsx`). The bar is its own form; row boxes join it with `form=`. Its polite status line says "3 selected". Content offers Publish and Unpublish (to those who may publish) and Delete; media offers Delete unused; Fans offers Download ticked Fans (CSV), through the usual export route with `ticked=yes`. A list's actions post to `<list>/bulk` (`src/admin/bulk-routes.ts`) with the ids, the action and the list's own settings (`back`: filters and page). Unpublish, Delete and Delete unused first go back to the list with `confirm` and `ids` in the address, which shows "Delete 3 Gigs?" and takes focus; its button posts again with `confirmed=yes`. Each item is then done as its single action would do it (`runBulk`, `src/admin/bulk-actions.ts`): a refused item is listed by name with why ("Not published: 1 Gig. Ulster Hall, Belfast: There are no unpublished changes to publish."), and the rest carry on. Media in use, live or in a Draft, is never deleted. Up to 100 items at a time (the largest page). The result and any refusal (`bulkError`, so a screen's other forms don't take it as theirs) come back in the list's address (`src/admin/bulk-query.ts`).

## Forms: checks and problems

Admin forms report every problem at once, in the GOV.UK pattern.

- **Rules** (`src/admin/forms/rules.ts`) are pure, so the browser and the server run the same ones. `CHECKS` holds the always-true rules (title, name, summary, search title and description, link, link-or-email, email, dates, URL name, an Approval's note), with `LIMITS` for their lengths. Each field names its rule (`check` on a SettingsField), rather than each form having one schema, so the browser can check a field as you leave it from its `data-check` attribute. Forms not yet moved onto these rules keep their old checks and limits until they are, so nothing already saved is refused by a form that can't yet show why. `farFutureWarning` and `longBodyWarning` ask rather than refuse.
- **Server**: a form's field check (such as `gigFieldsFromInput`) runs every field through `checkFields` (`src/admin/forms/problems.ts`), or `checkFieldsAsync` when a check looks something up (such as whether a chosen image is the Artist's own), and throws `FormProblems` with all of them. A problem in a list (a Photo gallery's photos, a Video gallery's videos) is one problem for the list, with a `detail` naming the row at fault. `need(CHECKS.x(value), field, messages)` uses a rule, optionally with the form's own wording (such as "Enter the venue." for a missing name), kept in `src/admin/forms/messages.ts` so the field (`messages`) and the server use the same. `handleStaffForm` sends them back in the address: `error`/`field` for the first, `problems=field:code,…` for all, and `detail` from the first problem that has one.
- **Screen**: read them with `problemsFromQuery(query)` and pass them to `FormChecks` (which shows the error summary) and to `SettingsFields`/`Field` (`problems`, or `error` with `summarised`). Each problem's message shows above its field, which gets `aria-invalid` and `aria-describedby`. The summary ("There is a problem") links to each field, takes focus, and puts "Error: " in front of the page title.
- **Browser**: `FormChecks` checks a field with a `check` (`data-check`) as you leave it, and the whole form when it is sent. It holds a form with problems back and shows the summary. A field with a `count` gets a counter that turns amber near its limit and red past it; screen readers hear the count when typing pauses. A field with a `warn` shows its question when you leave it. The server checks everything again.
- Forms on this so far: Gigs, News posts, Songs, Releases, Photo and Video galleries, the Artist profile, Line-up members, press quotes and presale codes, Page and Component settings, a Site's Pages, privacy details, redirects and Theme (every unreadable or invalid token at once), Staff and Staff invitations, Artists, the mailing list, Bandsintown, spreadsheet import (upload and column matching), an Approval's send-back note, and Billing. A screen with many small forms (Approvals) has one `FormChecks` around them all: only the form being sent is checked. A problem whose control isn't `<idPrefix>-<field>` (a Component's settings, the Saved theme name, an Approval's note, the billing period) carries its own `id` for the summary to link to. The media item form moves with the media library (#123). List-like fields (an image checklist, the tracklist, photos, videos) give their first control or their fieldset the field's id, so the summary can link to it.
