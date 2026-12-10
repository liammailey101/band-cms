import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { Mailer } from "../admin/sign-in";

/**
 * Development stand-in for an email service: prints each sign-in link to the
 * terminal, and appends it to `EMAIL_OUTBOX_DIR/outbox.jsonl` when that is set
 * (the end-to-end tests read links from there). A real email service replaces
 * this before the platform is deployed.
 */
export function devMailer(outboxDir = process.env.EMAIL_OUTBOX_DIR): Mailer {
  return {
    async send(email) {
      console.log(`\n[email] Sign-in link for ${email.to} (${email.workspaceName}):\n  ${email.link}\n`);
      if (outboxDir) {
        await mkdir(outboxDir, { recursive: true });
        await appendFile(path.join(outboxDir, "outbox.jsonl"), JSON.stringify(email) + "\n");
      }
    },
  };
}
