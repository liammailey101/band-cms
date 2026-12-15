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
