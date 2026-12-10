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
  - Navigation groups are Overview; Site (Pages, Theme, Privacy and cookies, Media library), Content, Fan club (Fans, Fan stories, Presale codes, Mailing list) and Inbox (Enquiries) for the current Artist; and Workspace (Approvals, Staff and roles, Billing for owners). Each Staff member sees only what their role allows.
  - `adminNav` in `admin-nav.ts` decides what each role sees and which item is current.
- **Top bar** (56px): the breadcrumb.
- **Main**: up to 1180px wide.

The current Artist comes from the requested path: an Artist, Site or Page in the URL, or the Staff member's only Artist. `proxy.ts` passes that path to layouts in the `x-bc-requested-path` header. Below 1024px the sidebar opens over the page from the Menu button.
