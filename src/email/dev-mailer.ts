import { appendFile, mkdir } from "node:fs/promises";
import path from "node:path";
import type { Email, Mailer } from "./mailer";

/**
 * Development stand-in for an email service: prints each sign-in link to the
 * terminal, and appends it to `EMAIL_OUTBOX_DIR/outbox.jsonl` when that is set
 * (the end-to-end tests read links from there). A real email service replaces
 * this before the platform is deployed.
 */
export function devMailer(outboxDir = process.env.EMAIL_OUTBOX_DIR): Mailer {
  return {
    async send(email) {
      const { what, from } = describe(email);
      console.log(`\n[email] ${what} for ${email.to} (${from}):\n  ${email.link}\n`);
      if (outboxDir) {
        await mkdir(outboxDir, { recursive: true });
        await appendFile(path.join(outboxDir, "outbox.jsonl"), JSON.stringify(email) + "\n");
      }
    },
  };
}

const STANDING_SUBJECTS = {
  "payment-failed": "Your payment didn't go through: update your payment details",
  suspended: "Your Workspace is suspended until payment is made",
  lifted: "Your Workspace is back: its Sites are available again",
  "closing-soon": "Your Workspace will be closed unless payment is made",
  closed: "Your Workspace is closed",
  exported: "Band CMS downloaded an Artist's export from your closed Workspace",
  "viewed-as": "Band CMS is viewing your admin in an emergency, without Support access",
} as const;

/** What the terminal says an email is, and who it is from. */
function describe(email: Email): { what: string; from: string } {
  switch (email.kind) {
    case "platform-sign-in":
      return { what: "Platform admin sign-in link", from: "Band CMS" };
    case "workspace-standing":
      return { what: `${STANDING_SUBJECTS[email.standing]}${email.on ? ` (${email.on})` : ""}`, from: "Band CMS" };
    case "sign-in":
      return { what: "Sign-in link", from: email.workspaceName };
    case "invitation":
      return { what: `Invitation from ${email.invitedByName}`, from: email.workspaceName };
    case "fan-sign-in":
      return { what: "Fan sign-in link", from: email.artistName };
    case "fan-invite":
      return { what: "Fan club invitation from a friend", from: email.artistName };
    case "enquiry":
      return { what: `Enquiry from the ${email.formName} form`, from: email.siteName };
    case "help-request":
      return { what: `Help request: ${email.subject}`, from: email.staffName };
    case "ai-budget":
      return { what: `AI spend for ${email.month} has reached ${email.percent}% of the budget (${email.spent} of ${email.budget})`, from: "Band CMS" };
    case "help-reply":
      return { what: `Reply to your help request: ${email.subject}`, from: `${email.fromName} at Band CMS` };
    case "help-customer-replied":
      return { what: `Customer replied: ${email.subject}`, from: email.staffName };
    case "ai-creator-ask":
      return { what: `${email.staffName} asks you to ${email.buying === "steps" ? "buy more AI steps" : "pay for Design with AI"} on ${email.siteName}`, from: email.workspaceName };
    case "wizard-build-ask":
      return { what: `${email.staffName} asks you to build a new Site for ${email.artistName}`, from: email.workspaceName };
    case "social-post-failed":
      return { what: `Social post about "${email.itemTitle}" not sent to ${email.networks.join(", ")}`, from: email.artistName };
  }
}
