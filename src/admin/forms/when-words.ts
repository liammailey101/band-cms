/** The kinds of date and time box the admin uses. */
export type WhenKind = "date" | "time" | "datetime-local";

const DAY = new Intl.DateTimeFormat("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

function dateWords(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return "";
  const [year, month, day] = match.slice(1).map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  // 30 February rolls over to March: not a real date.
  if (date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return "";
  return DAY.format(date).replace(",", "");
}

function timeWords(value: string): string {
  const match = /^(\d{2}):(\d{2})$/.exec(value);
  if (!match) return "";
  const [hours, minutes] = match.slice(1).map(Number);
  if (hours > 23 || minutes > 59) return "";
  const twelve = hours % 12 === 0 ? 12 : hours % 12;
  return `${value} (${twelve}${minutes ? `:${match[2]}` : ""}${hours < 12 ? "am" : "pm"})`;
}

/**
 * A date or time box's value in words, day first, as UK Staff read it ("Thursday 3 December 2026"):
 * browsers show the box itself in their own order, which may be month first. "" when empty or impossible.
 */
export function whenInWords(kind: WhenKind, value: string): string {
  if (kind === "date") return dateWords(value);
  if (kind === "time") return timeWords(value);
  const [date, time = ""] = value.split("T");
  const day = dateWords(date);
  return day && /^\d{2}:\d{2}$/.test(time) && timeWords(time) ? `${day} at ${time}` : "";
}
