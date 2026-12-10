import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { Mailer } from "./mailer";

/**
 * Development stand-in for an email service: prints each sign-in link to the
 * terminal, and appends it to `EMAIL_OUTBOX_DIR/outbox.jsonl` when that is set
 * (the end-to-end tests read links from there). A real email service replaces
 * this before the platform is deployed.
 */
export function devMailer(outboxDir = process.env.EMAIL_OUTBOX_DIR): Mailer {
  return {
    async send(email) {
      const what = email.kind === "invitation" ? `Invitation from ${email.invitedByName}` : email.kind === "fan-sign-in" ? "Fan sign-in link" : "Sign-in link";
      const from = email.kind === "fan-sign-in" ? email.artistName : email.workspaceName;
      console.log(`\n[email] ${what} for ${email.to} (${from}):\n  ${email.link}\n`);
      if (outboxDir) {
        await mkdir(outboxDir, { recursive: true });
        await appendFile(path.join(outboxDir, "outbox.jsonl"), JSON.stringify(email) + "\n");
      }
    },
  };
}
