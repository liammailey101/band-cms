import { isRealDate } from "@/content/fields";

/**
 * The rules every admin form checks whatever is being saved (a Draft or a
 * publish), shared by the browser (checked as you leave a field) and the
 * server (which checks everything again). Pure functions, safe in both.
 */

/** The longest each kind of text may be. Forms show a counter before the limit is reached. */
export const LIMITS = {
  title: 120,
  name: 200,
  summary: 160,
  seoTitle: 60,
  seoDescription: 160,
  note: 2000,
  /** Alt text for an image (250 once the media form moves to the shared rules, with #121). */
  altText: 500,
} as const;

/** Where a counter turns amber; otherwise at 90% of the limit. */
const WARN_AFTER: Partial<Record<keyof typeof LIMITS, number>> = { summary: 150, seoDescription: 150 };

export type CheckResult<T> = { ok: true; value: T } | { ok: false; code: ProblemCode };

/** Every problem a rule can find. Each has a message in WORKSPACE_ERROR_MESSAGES. */
export type ProblemCode =
  | "title-missing"
  | "title-too-long"
  | "name-missing"
  | "name-too-long"
  | "summary-too-long"
  | "seo-title-too-long"
  | "seo-description-too-long"
  | "link-invalid"
  | "email-invalid"
  | "date-invalid"
  | "slug-invalid"
  | "note-missing"
  | "note-too-long";

const ok = <T>(value: T): CheckResult<T> => ({ ok: true, value });
const problem = (code: ProblemCode): CheckResult<never> => ({ ok: false, code });

function limited(max: number, tooLong: ProblemCode, missing?: ProblemCode) {
  return (raw: string): CheckResult<string> => {
    const text = raw.trim();
    if (missing && !text) return problem(missing);
    return text.length > max ? problem(tooLong) : ok(text);
  };
}

const EMAIL = /^[^\s@<>()"]+@[^\s@<>()"]+\.[^\s@<>()"]+$/;
/** https://, a host with a dot in it, then any path. */
const HTTPS = /^https:\/\/[^\s"<>/]+\.[^\s"<>/]+(\/[^\s"<>]*)?$/;
/** A URL name: lower-case letters and numbers in words joined by single hyphens. */
export const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
export const MAX_SLUG = 80;
/** A scheme such as https: or mailto: (but not host:port, whose colon is followed by a digit). */
const SCHEME = /^[a-z][a-z0-9+.-]*:(?!\d)/i;
const MAX_LINK = 500;

/** An https address; `https://` is added when it was left off. Empty is null. */
function link(raw: string): CheckResult<string | null> {
  const text = raw.trim();
  if (!text) return ok(null);
  const full = SCHEME.test(text) ? text : `https://${text}`;
  return full.length <= MAX_LINK && HTTPS.test(full) ? ok(full) : problem("link-invalid");
}


/**
 * The always-true rules, by name. A form field names its rule (SettingsField `check`), and the
 * same rule runs in the browser and on the server.
 */
export const CHECKS = {
  title: limited(LIMITS.title, "title-too-long", "title-missing"),
  name: limited(LIMITS.name, "name-too-long", "name-missing"),
  /** A name that may be left empty, such as a Gig's city. */
  optionalName: limited(LIMITS.name, "name-too-long"),
  summary: limited(LIMITS.summary, "summary-too-long"),
  seoTitle: limited(LIMITS.seoTitle, "seo-title-too-long"),
  seoDescription: limited(LIMITS.seoDescription, "seo-description-too-long"),
  /** A note sent back with a Draft, saying what needs changing. */
  note: limited(LIMITS.note, "note-too-long", "note-missing"),
  link,
  /** Where an email fits as well as a link: an email address becomes a mailto link. */
  linkOrEmail: (raw: string): CheckResult<string | null> => {
    const text = raw.trim();
    const email = text.replace(/^mailto:/i, "");
    if (EMAIL.test(email) && (text === email || /^mailto:/i.test(text))) return ok(`mailto:${email}`);
    return link(text);
  },
  email: (raw: string): CheckResult<string> => {
    const text = raw.trim();
    return text.length <= 320 && EMAIL.test(text) ? ok(text) : problem("email-invalid");
  },
  /** A real day as yyyy-mm-dd, which must be given. */
  requiredDate: (raw: string): CheckResult<string> => {
    const text = raw.trim();
    return isRealDate(text) ? ok(text) : problem("date-invalid");
  },
  /** A real day as yyyy-mm-dd (what a date picker sends); empty is null. */
  date: (raw: string): CheckResult<string | null> => {
    const text = raw.trim();
    if (!text) return ok(null);
    return isRealDate(text) ? ok(text) : problem("date-invalid");
  },
  /** A URL name, in lower case; empty means "make it from the title". */
  slug: (raw: string): CheckResult<string> => {
    const text = raw.trim().toLowerCase();
    if (!text) return ok("");
    return text.length <= MAX_SLUG && SLUG.test(text) ? ok(text) : problem("slug-invalid");
  },
} as const;

export type CheckName = keyof typeof CHECKS;

/** For a date more than two years ahead: a question, not a refusal. */
export function farFutureWarning(day: string, now: Date) {
  if (!isRealDate(day)) return null;
  const limit = new Date(now);
  limit.setUTCFullYear(limit.getUTCFullYear() + 2);
  return new Date(`${day}T00:00:00Z`) > limit ? "This date is more than 2 years away. Are you sure?" : null;
}

const LONG_BODY_WORDS = 10_000;

/** For body text past 10,000 words: a warning, not a refusal. */
export function longBodyWarning(text: string) {
  const words = text.split(/\s+/).filter(Boolean).length;
  return words > LONG_BODY_WORDS ? "This is over 10,000 words. Long pages are hard to read: consider splitting it." : null;
}

/** Whether a counter on a `kind` field holding `length` characters should turn amber. */
export function nearLimit(kind: keyof typeof LIMITS, length: number) {
  return length > (WARN_AFTER[kind] ?? Math.floor(LIMITS[kind] * 0.9));
}

/** A counter's words and colour for a `kind` field holding `length` characters: "You have 12 characters remaining". */
export function counterOf(kind: keyof typeof LIMITS, length: number): { text: string; state: "ok" | "near" | "over" } {
  const left = LIMITS[kind] - length;
  const plural = (n: number) => (n === 1 ? "" : "s");
  if (left < 0) return { text: `You have ${-left} character${plural(-left)} too many`, state: "over" };
  return { text: `You have ${left} character${plural(left)} remaining`, state: nearLimit(kind, length) ? "near" : "ok" };
}
