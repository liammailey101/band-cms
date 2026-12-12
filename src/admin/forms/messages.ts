import type { ProblemMessages } from "./problems";

/**
 * Forms' own wording for the shared rules' problems, such as "Enter the venue." for a Gig's missing
 * name. Fields carry them (SettingsField `messages`) for the browser; the server's checks use the same.
 */
export const GIG_MESSAGES = { "date-invalid": "gig-date-invalid", "date-missing": "gig-date-invalid", "name-missing": "gig-venue-missing" } as const satisfies ProblemMessages;

export const RELEASE_MESSAGES = { "date-invalid": "release-date-invalid", "date-missing": "release-date-invalid", "link-invalid": "release-link-invalid" } as const satisfies ProblemMessages;

export const PRESS_MESSAGES = { "link-invalid": "press-link-invalid", "date-invalid": "press-date-invalid" } as const satisfies ProblemMessages;

export const PRESALE_MESSAGES = { "name-missing": "presale-title-missing", "link-invalid": "presale-link-invalid", "date-invalid": "presale-date-invalid", "date-missing": "presale-date-missing" } as const satisfies ProblemMessages;

/** Line-up members: their role. */
export const LINEUP_MESSAGES = { "name-missing": "member-role-missing" } as const satisfies ProblemMessages;

/** Photo and Video galleries. */
export const GALLERY_MESSAGES = { "date-invalid": "gallery-date-invalid", "date-missing": "gallery-date-invalid" } as const satisfies ProblemMessages;

/** Bandsintown connect: the artist's name as it is on Bandsintown. */
export const BANDSINTOWN_ARTIST_MESSAGES = { "name-missing": "bandsintown-artist-missing", "name-too-long": "bandsintown-artist-missing" } as const satisfies ProblemMessages;
