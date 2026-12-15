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
  "own-account": "You can't remove yourself or change your own role. Ask another Platform owner.",
  "last-owner": "There must always be at least one Platform owner.",
  "code-wrong": "That code didn't work. Enter the 6-digit code your authenticator app shows now.",
  "too-many-codes": "Too many wrong codes. Ask for a new sign-in link and start again.",
  "passkey-failed": "That passkey couldn't be checked. Try again, or use another way to sign in.",
  "reason-missing": "Say why.",
} as const;

export type PlatformErrorCode = keyof typeof PLATFORM_ERROR_MESSAGES;

export function platformErrorMessage(code: string | undefined | null) {
  return code && code in PLATFORM_ERROR_MESSAGES ? PLATFORM_ERROR_MESSAGES[code as PlatformErrorCode] : null;
}
