/** Emails the admin sends: a sign-in link, or an invitation to join a Workspace (which also signs in). */
export type AdminEmail =
  | { kind: "sign-in"; to: string; workspaceName: string; link: string }
  | { kind: "invitation"; to: string; workspaceName: string; invitedByName: string; link: string };

/** Sends admin emails. Swapped for a real email service when deployed. */
export type Mailer = { send(email: AdminEmail): Promise<void> };
