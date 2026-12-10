/**
 * Spreadsheet values as people type them, turned into what the admin's forms
 * take: dates as 2026-12-10, times as 20:30, lists one item per line. A
 * value that can't be read is passed on as it is, for the form's own checks
 * to refuse with their usual message.
 */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];

const pad = (n: number) => String(n).padStart(2, "0");
function ymd(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  const real = date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
  return real && year >= 1000 ? `${year}-${pad(month)}-${pad(day)}` : null;
}
const monthOf = (name: string) => {
  const at = MONTHS.indexOf(name.slice(0, 3).toLowerCase());
  return at < 0 ? null : at + 1;
};

/**
 * "2026-12-10", "10/12/2026" (UK order: day first), "10.12.26", "10 Dec 2026",
 * "December 10, 2026", or with a time after it. With `yearMeans`, a bare year
 * ("1980") is 1 January of that year, as discographies often give only years.
 */
export function importDate(text: string, options: { yearMeans?: "first-of-january" } = {}) {
  const value = text.trim();
  let m = /^(\d{4})-(\d{1,2})-(\d{1,2})(?:[ T].*)?$/.exec(value);
  if (m) return ymd(+m[1], +m[2], +m[3]) ?? value;
  m = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})(?:\s.*)?$/.exec(value);
  if (m) {
    const year = m[3].length === 2 ? (+m[3] > 50 ? 1900 : 2000) + +m[3] : +m[3];
    return ymd(year, +m[2], +m[1]) ?? value;
  }
  m = /^(\d{1,2})(?:st|nd|rd|th)?\s+([a-z]+)\.?,?\s+(\d{4})$/i.exec(value);
  if (m && monthOf(m[2])) return ymd(+m[3], monthOf(m[2])!, +m[1]) ?? value;
  m = /^([a-z]+)\.?\s+(\d{1,2})(?:st|nd|rd|th)?,?\s+(\d{4})$/i.exec(value);
  if (m && monthOf(m[1])) return ymd(+m[3], monthOf(m[1])!, +m[2]) ?? value;
  if (options.yearMeans && /^\d{4}$/.test(value)) return `${value}-01-01`;
  return value;
}

/** "20:30", "8:30pm", "8pm", "20.30" or "2030" as 24-hour "20:30". */
export function importTime(text: string) {
  const value = text.trim().toLowerCase();
  const m = /^(\d{1,2})(?:[:.]?(\d{2}))?(?::\d{2})?\s*(am|pm)?$/.exec(value);
  if (!m) return text.trim();
  let hours = +m[1];
  const minutes = m[2] ? +m[2] : 0;
  if (m[3] === "pm" && hours < 12) hours += 12;
  if (m[3] === "am" && hours === 12) hours = 0;
  if (!m[3] && !m[2]) return text.trim();
  return hours < 24 && minutes < 60 ? `${pad(hours)}:${pad(minutes)}` : text.trim();
}

/** The items of a cell, split at semicolons and line breaks (or `separator`), empty ones dropped. */
export function listOf(text: string, separator: RegExp = /\s*(?:;|\n)\s*/) {
  return text
    .split(separator)
    .map((item) => item.trim())
    .filter(Boolean);
}
