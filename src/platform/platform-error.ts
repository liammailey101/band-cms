/**
 * Something the Platform admin refuses to do, such as adding Platform staff
 * with an address already in use. Its code travels in the query string; the
 * screen shows the message.
 */
export class PlatformError extends Error {
  constructor(
    readonly code: PlatformErrorCode,
    /** The form field at fault, so the screen can mark it. */
    readonly field?: string,
  ) {
    super(PLATFORM_ERROR_MESSAGES[code]);
  }
}

export const PLATFORM_ERROR_MESSAGES = {
  "email-invalid": "Enter a valid email address, such as name@bandcms.com.",
  "name-missing": "Enter their name.",
  "name-too-long": "Names must be 200 characters or fewer.",
  "role-invalid": "Choose Platform owner or Platform support.",
  "email-taken": "That address already belongs to Platform staff.",
  "not-found": "That person is not Platform staff.",
  "sign-in-ended": "This sign-in has ended. Ask for a new sign-in link.",
  "own-account": "You can't remove yourself or change your own role. Ask another Platform owner.",
  "workspace-name-missing": "Enter the Workspace's name.",
  "workspace-not-found": "That Workspace isn't there any more.",
  "address-invalid": "An address can use only letters, numbers and hyphens, must start and end with a letter or number, and must be 63 characters or fewer.",
  "address-reserved": "That address is reserved for Band CMS itself. Choose another.",
  "address-taken": "That address is already in use. Choose another.",
  "already-staff": "That person is already in this Workspace.",
  "invitation-not-found": "That invitation has been used or cancelled already.",
  "reason-missing": "Say why. The Workspace's owners will see the reason.",
  "plan-invalid": "Choose Standard, Plus or Pro.",
  "date-invalid": "Enter a real date, such as 10/12/2027.",
  "date-not-future": "The free period must end after today. Leave it empty for billed as usual.",
  "reason-too-long": "Reasons must be 500 characters or fewer.",
  "site-not-found": "That Site isn't in this Workspace.",
  "free-builds-invalid": "Enter how many free builds to give, from 1 to 20.",
  "workspace-closed": "That Workspace is closed. Reopen it first.",
  "workspace-not-closed": "That Workspace isn't closed.",
  "support-access-needed": "This Workspace hasn't given Support access. Ask an owner to give it on Get help, or, as a Platform owner in an emergency, give a reason.",
  "no-owner": "This Workspace has no owner to view as.",
  "help-request-not-found": "There's no such help request.",
  "ai-budget-invalid": "Enter a whole number of dollars, such as 500, or leave it empty for no budget.",
  "help-reply-missing": "Write your reply.",
  "help-reply-too-long": "Replies must be 5,000 characters or fewer.",
  "close-not-confirmed": "Tick to confirm you understand what closing does.",
  "reopen-too-late": "It's been more than 90 days, so everything in it has been or is being deleted.",
  "already-suspended": "That Workspace is already suspended by Band CMS.",
  "not-suspended": "That Workspace isn't suspended.",
  "standard-needs-confirming": "Check what stops on Standard, then tick to confirm, or choose another Plan.",
  "code-wrong": "That code didn't work. Enter the 6-digit code your authenticator app shows now.",
  "too-many-codes": "Too many wrong codes. Ask for a new sign-in link and start again.",
  "passkey-failed": "That passkey couldn't be checked. Try again, or use another way to sign in.",
} as const;

export type PlatformErrorCode = keyof typeof PLATFORM_ERROR_MESSAGES;

export function platformErrorMessage(code: string | undefined | null) {
  return code && code in PLATFORM_ERROR_MESSAGES ? PLATFORM_ERROR_MESSAGES[code as PlatformErrorCode] : null;
}
