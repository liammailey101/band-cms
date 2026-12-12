import type { ProblemMessages } from "./problems";

/**
 * Forms' own wording for the shared rules' problems, such as "Enter the venue." for a Gig's missing
 * name. Fields carry them (SettingsField `messages`) for the browser; the server's checks use the same.
 */
export const GIG_MESSAGES = { "date-invalid": "gig-date-invalid", "name-missing": "gig-venue-missing" } as const satisfies ProblemMessages;

export const RELEASE_MESSAGES = { "date-invalid": "release-date-invalid", "link-invalid": "release-link-invalid" } as const satisfies ProblemMessages;

/** Photo and Video galleries. */
export const GALLERY_MESSAGES = { "date-invalid": "gallery-date-invalid" } as const satisfies ProblemMessages;
