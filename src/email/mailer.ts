export type SignInEmail = { to: string; workspaceName: string; link: string };

/** Sends sign-in emails. Swapped for a real email service when deployed. */
export type Mailer = { send(email: SignInEmail): Promise<void> };
