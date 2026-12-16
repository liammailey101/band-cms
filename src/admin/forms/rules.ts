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
  altText: 250,
  caption: 300,
  credit: 120,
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
  | "note-too-long"
  | "date-missing"
  | "alt-text-too-long"
  | "alt-text-unhelpful"
  | "caption-too-long"
  | "credit-too-long";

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

/** Alt text that only says it is an image. */
const NOT_A_DESCRIPTION = new Set(["image", "photo", "photograph", "picture", "pic", "img", "graphic", "untitled"]);
/** Alt text that is a file name, or a camera's or phone's name for a file. */
const FILE_NAME = [/^\S+\.(jpe?g|png|gif|webp|avif|heic|heif|tiff?|bmp|svg)$/i, /^(img|dsc|dscn|dscf|pxl|mvimg|vid)[_-]?\d+/i, /^screenshot[\s_-]*\d/i];

/** Alt text for an image: 250 characters or fewer, saying what it shows (not "photo", nor a file name). Empty is allowed: whether it is needed depends on where the image is used. */
function altText(raw: string): CheckResult<string> {
  const text = raw.trim();
  if (text.length > LIMITS.altText) return problem("alt-text-too-long");
  const words = text.toLowerCase().replace(/^(an?|the)\s+/, "");
  if (text && (NOT_A_DESCRIPTION.has(words) || FILE_NAME.some((name) => name.test(text)))) return problem("alt-text-unhelpful");
  return ok(text);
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
  altText,
  caption: limited(LIMITS.caption, "caption-too-long"),
  credit: limited(LIMITS.credit, "credit-too-long"),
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
    if (!text) return problem("date-missing");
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

/** Fields whose counter always shows, as its length is part of writing it well (lists and search results cut it). */
const ALWAYS_COUNTED: ReadonlySet<keyof typeof LIMITS> = new Set(["summary", "seoDescription"]);

/** How close to the limit a counter appears: within 20% of it, as in the GOV.UK character count. */
const SHOW_COUNTER_FROM = 0.8;

/**
 * A counter's words and colour for a `kind` field holding `length` characters: "You have 12 characters
 * remaining". `shown` is false until the field is within 20% of its limit, except for always-counted fields.
 */
export function counterOf(kind: keyof typeof LIMITS, length: number): { text: string; state: "ok" | "near" | "over"; shown: boolean } {
  const left = LIMITS[kind] - length;
  const plural = (n: number) => (n === 1 ? "" : "s");
  const shown = ALWAYS_COUNTED.has(kind) || length >= Math.ceil(LIMITS[kind] * SHOW_COUNTER_FROM);
  if (left < 0) return { text: `You have ${-left} character${plural(-left)} too many`, state: "over", shown: true };
  return { text: `You have ${left} character${plural(left)} remaining`, state: nearLimit(kind, length) ? "near" : "ok", shown };
}
