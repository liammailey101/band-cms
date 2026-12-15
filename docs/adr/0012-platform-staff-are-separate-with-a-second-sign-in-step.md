# Platform staff are separate accounts with a second sign-in step

The people running Band CMS (Platform staff) sign in to the Platform admin with accounts of their own, never as Staff of a Workspace, at an address of their own (`platform.` beside the Workspaces' `admin.`). They sign in with an emailed link plus a second step, a passkey or an authenticator-app code, and their sessions end after 8 hours. Only existing Platform staff can add more; the first is created by a script at deploy.

We chose this over reusing Staff accounts with a "platform" flag, and over the emailed link alone that Staff use, because the Platform admin can see and change every customer: one stolen inbox must not be enough to reach all of them. Keeping the accounts apart also keeps ADR 0004's isolation intact, since no Workspace account ever gains reach beyond its Workspace. The cost is a second sign-in system to build and keep, and a little friction for us each day.
