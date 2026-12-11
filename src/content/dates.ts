/**
 * Dates on Sites are shown, and typed by Staff, in UK time: Release 1 serves
 * the UK only (a per-Workspace time zone can come later).
 */
export const SITE_TIME_ZONE = "Europe/London";

/** The year, month and day of an instant in UK time. */
export function siteDateParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: SITE_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return { year: get("year"), month: get("month"), day: get("day") };
}

/** "10 December 2026", or with `short` "10 Dec 2026". */
export function formatSiteDate(date: Date, style: "short" | "long" = "long") {
  return new Intl.DateTimeFormat("en-GB", { timeZone: SITE_TIME_ZONE, day: "numeric", month: style, year: "numeric" }).format(date);
}

/** "10 December 2026, 09:30". */
export function formatSiteDateTime(date: Date) {
  return new Intl.DateTimeFormat("en-GB", { timeZone: SITE_TIME_ZONE, day: "numeric", month: "long", year: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date);
}

/** "2026-12-10": for `<time datetime>`. */
export function isoSiteDate(date: Date) {
  const { year, month, day } = siteDateParts(date);
  return `${year}-${month}-${day}`;
}

/** A `datetime-local` form value ("2026-12-10T09:30") read as UK time; null when empty or not a real time. */
export function parseSiteDateTime(value: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(value.trim());
  if (!match) return null;
  const [, y, mo, d, h, mi] = match.map(Number);
  const asUtc = Date.UTC(y, mo - 1, d, h, mi);
  // The UK is UTC or UTC+1: find the offset at that moment and take it off.
  const guess = new Date(asUtc - offsetMinutes(new Date(asUtc)) * 60_000);
  const result = new Date(asUtc - offsetMinutes(guess) * 60_000);
  const back = siteDateTimeValue(result);
  return back === value.trim() ? result : null;
}

/** An instant as a `datetime-local` value in UK time. */
export function siteDateTimeValue(date: Date) {
  const parts = new Intl.DateTimeFormat("en-GB", {
    timeZone: SITE_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  return `${get("year")}-${get("month")}-${get("day")}T${get("hour")}:${get("minute")}`;
}

function offsetMinutes(date: Date) {
  const local = siteDateTimeValue(date);
  const [, y, mo, d, h, mi] = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(local)!.map(Number);
  return Math.round((Date.UTC(y, mo - 1, d, h, mi) - Math.floor(date.getTime() / 60_000) * 60_000) / 60_000);
}

/** A day such as a Gig's ("2026-12-10") as an instant at midday UTC, so its UK day is that same day in any season. */
export function middayOf(day: string) {
  return new Date(`${day}T12:00:00Z`);
}

/** A day ("2026-12-10") as "Thu 10 Dec 2026" (`short`), "Thursday 10 December 2026" (`long`) or "10 Dec 2026" (`compact`). */
export function formatSiteDay(day: string, style: "short" | "long" | "compact" = "long") {
  const words = style === "long" ? "long" : "short";
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "UTC", weekday: words, day: "numeric", month: words, year: "numeric" }).formatToParts(middayOf(day));
  const get = (type: string) => parts.find((p) => p.type === type)!.value;
  const date = `${get("day")} ${get("month")} ${get("year")}`;
  return style === "compact" ? date : `${get("weekday")} ${date}`;
}
