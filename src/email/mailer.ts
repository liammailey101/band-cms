/** Emails the admin sends: a sign-in link, or an invitation to join a Workspace (which also signs in). */
export type AdminEmail =
  | { kind: "sign-in"; to: string; workspaceName: string; link: string }
  | { kind: "invitation"; to: string; workspaceName: string; invitedByName: string; link: string };

/** Emails band Sites send, from the Artist: a Fan's sign-in (or sign-up) link, or a Fan's invitation to a friend to join. */
export type FanEmail =
  | { kind: "fan-sign-in"; to: string; artistName: string; link: string }
  | { kind: "fan-invite"; to: string; artistName: string; link: string };

/** Every email the platform sends. */
export type Email = AdminEmail | FanEmail;

/** Sends the platform's emails. Swapped for a real email service when deployed. */
export type Mailer = { send(email: Email): Promise<void> };
