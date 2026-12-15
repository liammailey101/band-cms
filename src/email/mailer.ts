import type { AiPurchaseKind, EnquiryAnswer } from "../db/schema";

/** Emails the admin sends: a sign-in link, or an invitation to join a Workspace (which also signs in). */
export type AdminEmail =
  | { kind: "sign-in"; to: string; workspaceName: string; link: string }
  | { kind: "invitation"; to: string; workspaceName: string; invitedByName: string; link: string };

/** Emails band Sites send, from the Artist: a Fan's sign-in (or sign-up) link, or a Fan's invitation to a friend to join. */
export type FanEmail =
  | { kind: "fan-sign-in"; to: string; artistName: string; link: string }
  | { kind: "fan-invite"; to: string; artistName: string; link: string };

/**
 * An enquiry a visitor sent with an enquiry form, to the address the form
 * names. Replies go to the visitor; `link` opens it in the admin.
 */
export type EnquiryEmail = {
  kind: "enquiry";
  to: string;
  replyTo: string;
  artistName: string;
  siteName: string;
  formName: string;
  answers: EnquiryAnswer[];
  link: string;
};

/** To the Staff member who sent a Social post that a network refused; `link` opens the Artist's social log. */
export type SocialPostFailedEmail = { kind: "social-post-failed"; to: string; artistName: string; itemTitle: string; networks: string[]; link: string };

/**
 * A Get help request from a Staff member, to Band CMS support; replies go to
 * the Staff member. `subject` starts "PRIORITY" for a Pro Site. `link` is the
 * admin page they asked from.
 */
export type HelpRequestEmail = {
  kind: "help-request";
  to: string;
  replyTo: string;
  subject: string;
  staffName: string;
  workspaceName: string;
  siteName: string;
  plan: string;
  message: string;
  link: string;
  /** The request in the Platform admin's Help requests inbox, to reply from (#276). */
  inboxLink: string;
};

/** To a Workspace owner: a Designer asks them to pay for the AI site creator on a Site; `link` opens its Design with AI screen. */
/** A Designer asks an owner to pay for the AI site creator, or a step pack of AI steps (#217), on a Site. */
export type AiCreatorAskEmail = { kind: "ai-creator-ask"; buying: AiPurchaseKind; to: string; staffName: string; siteName: string; artistName: string; workspaceName: string; link: string };

/** To a Workspace owner: a Designer asks them to build a Design direction from a New Site wizard (#296); `link` opens the wizard's Design directions. */
export type WizardBuildAskEmail = { kind: "wizard-build-ask"; to: string; staffName: string; artistName: string; workspaceName: string; link: string };

/** A Platform admin sign-in link, to Platform staff (ADR 0012). */
export type PlatformEmail = { kind: "platform-sign-in"; to: string; link: string };

/**
 * To each owner of a Workspace, about its standing (#273): a payment failed
 * (Stripe retries for about two weeks), it was Suspended for non-payment, or
 * that was lifted; it will be closed soon after months Suspended, or it was
 * closed (#274). `link` opens its Billing screen.
 */
export type StandingEmail = {
  kind: "workspace-standing";
  standing: "payment-failed" | "suspended" | "lifted" | "closing-soon" | "closed" | "exported" | "viewed-as";
  to: string;
  workspaceName: string;
  link: string;
  /** For "closing-soon": the day it will be closed; for "closed": the day everything in it is deleted for good (#274). */
  on?: string;
  /** Why Band CMS did it, when a Platform owner did (closed, or downloaded an export). */
  reason?: string;
};

/** Every email the platform sends. */
/**
 * Band CMS's reply to a help request (#276), to the Staff member who asked.
 * `replyTo` carries the request's tag, so their email reply threads back;
 * `link` opens the request under Get help.
 */
export type HelpReplyEmail = { kind: "help-reply"; to: string; replyTo: string; subject: string; workspaceName: string; fromName: string; body: string; link: string };

/** To Band CMS support: a customer answered a help request (#276). `link` opens it in the Platform admin. */
export type HelpCustomerRepliedEmail = { kind: "help-customer-replied"; to: string; subject: string; workspaceName: string; staffName: string; body: string; link: string };

/** To Platform owners: the AI site creator's spend this month passed 80% or 100% of the budget (#277). `link` opens AI spend. */
export type AiBudgetEmail = { kind: "ai-budget"; to: string; percent: 80 | 100; spent: string; budget: string; month: string; link: string };

export type Email = AiBudgetEmail | PlatformEmail | StandingEmail | AdminEmail | FanEmail | EnquiryEmail | SocialPostFailedEmail | HelpRequestEmail | HelpReplyEmail | HelpCustomerRepliedEmail | AiCreatorAskEmail | WizardBuildAskEmail;

/** Sends the platform's emails. Swapped for a real email service when deployed. */
export type Mailer = { send(email: Email): Promise<void> };
