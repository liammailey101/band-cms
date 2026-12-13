/**
 * The Countdown Component's maths (CONTEXT.md: Home takeover), shared by the server, which renders
 * the time left so the Page works without JavaScript, and the browser, which then ticks it.
 * Kept free of anything server-only, since the clock runs in visitors' browsers.
 */

/** The units a Countdown can show, largest first. */
export const COUNTDOWN_UNITS = ["days", "hours", "minutes", "seconds"] as const;
export type CountdownUnit = (typeof COUNTDOWN_UNITS)[number];

const UNIT_MS: Record<CountdownUnit, number> = { days: 86_400_000, hours: 3_600_000, minutes: 60_000, seconds: 1000 };
const UNIT_NAMES: Record<CountdownUnit, [one: string, many: string]> = {
  days: ["day", "days"],
  hours: ["hour", "hours"],
  minutes: ["minute", "minutes"],
  seconds: ["second", "seconds"],
};

/** The units shown, days down to `smallest`. */
export function unitsDownTo(smallest: CountdownUnit): CountdownUnit[] {
  return COUNTDOWN_UNITS.slice(0, COUNTDOWN_UNITS.indexOf(smallest) + 1);
}

export type TimeLeft = { unit: CountdownUnit; value: number }[];

/**
 * The time left from `now` to `target`, in the units shown, or null once the target has come.
 * Time is counted as it passes, so a day is 24 hours even across the clock change (the night the
 * clocks go forward is 23 hours from midday to midday). The smallest unit is rounded up, so the
 * clock never reads zero before the time comes.
 */
export function timeLeft(target: number, now: number, units: readonly CountdownUnit[]): TimeLeft | null {
  const ms = target - now;
  if (ms <= 0 || units.length === 0) return null;
  const smallest = units[units.length - 1];
  let rest = Math.ceil(ms / UNIT_MS[smallest]) * UNIT_MS[smallest];
  return units.map((unit) => {
    const value = Math.floor(rest / UNIT_MS[unit]);
    rest -= value * UNIT_MS[unit];
    return { unit, value };
  });
}

/** "1 day", "3 hours". */
export function unitText(unit: CountdownUnit, value: number) {
  return `${value} ${UNIT_NAMES[unit][value === 1 ? 0 : 1]}`;
}

/** The unit's name for a number shown on its own, such as "days" under "12". */
export function unitName(unit: CountdownUnit, value: number) {
  return UNIT_NAMES[unit][value === 1 ? 0 : 1];
}

/**
 * What screen readers are told: the time left to the minute, such as "2 days, 3 hours and 5 minutes"
 * (seconds would be out of date as soon as read), "less than a minute" at the end. Units at zero
 * are left out.
 */
export function spokenTimeLeft(target: number, now: number, units: readonly CountdownUnit[]): string | null {
  const calm = units.filter((unit) => unit !== "seconds");
  if (target - now <= 0) return null;
  if (calm.length === 0 || (calm.at(-1) === "minutes" && target - now < UNIT_MS.minutes)) return "less than a minute";
  const left = timeLeft(target, now, calm)!;
  // Rounded up, so at least one unit is above zero.
  const parts = left.filter((part) => part.value > 0).map((part) => unitText(part.unit, part.value));
  return parts.length === 1 ? parts[0] : `${parts.slice(0, -1).join(", ")} and ${parts.at(-1)}`;
}
