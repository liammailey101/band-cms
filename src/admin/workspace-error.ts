/**
 * A request the Workspace cannot carry out, such as an Artist with no name, a
 * Site address already in use, or an action the Staff member's role forbids. Also thrown for an Artist that is not in this
 * Workspace, so another Workspace's Artists look exactly like ones that do not
 * exist. Its code travels in the query string; the screen shows the message.
 */
export class WorkspaceError extends Error {
  constructor(readonly code: WorkspaceErrorCode) {
    super(WORKSPACE_ERROR_MESSAGES[code]);
  }
}

/** Every message the admin screens may show for a refused request, by code. */
export const WORKSPACE_ERROR_MESSAGES = {
  "artist-not-found": "That Artist is not in this Workspace.",
  "name-missing": "Give it a name.",
  "name-too-long": "Names must be 200 characters or fewer.",
  "address-invalid":
    "An address can use only letters, numbers and hyphens, must start and end with a letter or number, and must be 63 characters or fewer.",
  "address-reserved": "That address is reserved for Band CMS itself. Choose another.",
  "address-taken": "That address is already in use. Choose another.",
  "email-invalid": "Enter a valid email address.",
  "already-staff": "That person already has a Staff account in this Workspace.",
  "staff-not-found": "That person is not Staff of this Workspace.",
  "role-invalid": "Roles are Designer or Editor.",
  "owner-needs-no-roles": "Workspace owners can already do everything, so they need no roles.",
  "owner-cannot-be-removed": "A Workspace owner cannot be removed.",
  "not-permitted": "Your role on this Artist does not allow that.",
} as const;
export type WorkspaceErrorCode = keyof typeof WORKSPACE_ERROR_MESSAGES;

/** The message for a code from a query string, or null if it is not one of ours. */
export function workspaceErrorMessage(code: string | undefined) {
  return code && Object.hasOwn(WORKSPACE_ERROR_MESSAGES, code)
    ? WORKSPACE_ERROR_MESSAGES[code as WorkspaceErrorCode]
    : null;
}
