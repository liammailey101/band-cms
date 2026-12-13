import { z } from "zod";
import { siteHasPlus } from "../billing/plus-check";
import { parseSiteDateTime } from "../content/dates";
import { CountdownClock } from "./countdown-clock";
import { COUNTDOWN_UNITS, unitsDownTo } from "./countdown-time";
import { defineComponent } from "./definition";

/**
 * The Countdown Component (CONTEXT.md: Home takeover): counts down to a date and time in UK time,
 * with a label, and shows a message or nothing once it has come. A Plus feature.
 */

const countdownSchema = z
  .object({
    date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Choose the date to count down to."),
    time: z.string().regex(/^\d{2}:\d{2}$/, "Choose the time to count down to."),
    label: z.string().trim().max(200),
    units: z.enum(COUNTDOWN_UNITS),
    after: z.enum(["message", "hide"]),
    afterMessage: z.string().trim().max(200),
  })
  .refine((props) => parseSiteDateTime(`${props.date}T${props.time}`) !== null, { message: "That time doesn't happen in the UK (the clocks skip it).", path: ["time"] });
type CountdownProps = z.infer<typeof countdownSchema>;
/** Now, as the server loaded the Page; null where the Site isn't on Plus, so nothing shows. */
type CountdownData = { now: number } | null;

export function Countdown({ date, time, label, units, after, afterMessage, data }: CountdownProps & { data: CountdownData }) {
  const target = parseSiteDateTime(`${date}T${time}`);
  if (!data || !target) return null;
  return <CountdownClock target={target.getTime()} serverNow={data.now} units={unitsDownTo(units)} label={label} after={after} afterMessage={afterMessage} />;
}

export const countdownComponent = defineComponent<CountdownProps, CountdownData>({
  type: "countdown",
  name: "Countdown",
  description: "Counts down to a date and time (UK time), such as a release or the doors opening, then shows a message or nothing. Plus Sites only.",
  schema: countdownSchema,
  defaults: { date: "2027-01-01", time: "00:00", label: "Out in", units: "seconds", after: "message", afterMessage: "Out now" },
  fields: [
    { name: "date", label: "Date", kind: "date" },
    { name: "time", label: "Time (UK time)", kind: "time" },
    { name: "label", label: "Label", kind: "text", hint: "Optional, shown above the clock, such as New album out in." },
    {
      name: "units",
      label: "Show the time left down to",
      kind: "select",
      options: [
        { value: "days", label: "Days" },
        { value: "hours", label: "Hours" },
        { value: "minutes", label: "Minutes" },
        { value: "seconds", label: "Seconds" },
      ],
    },
    {
      name: "after",
      label: "Once the time has come",
      kind: "select",
      options: [
        { value: "message", label: "Show a message" },
        { value: "hide", label: "Show nothing" },
      ],
    },
    { name: "afterMessage", label: "Message", kind: "text", hint: "Shown once the time has come, such as Out now." },
  ],
  // The time left is worked out on every view, not kept with the cached Page.
  perVisitor: true,
  async load(_, context) {
    return (await siteHasPlus(context.db, context.siteId)) ? { now: context.now.getTime() } : null;
  },
  classNames: [
    { selector: ".c-countdown", description: "Countdown: the whole countdown" },
    { selector: ".c-countdown--over", description: "Countdown: once the time has come, showing its message" },
    { selector: ".c-countdown__label", description: "Countdown: the label above the clock" },
    { selector: ".c-countdown__clock", description: "Countdown: the clock" },
    { selector: ".c-countdown__units", description: "Countdown: the row of numbers" },
    { selector: ".c-countdown__unit", description: "Countdown: one number with its unit" },
    { selector: ".c-countdown__unit--days, .c-countdown__unit--hours, .c-countdown__unit--minutes, .c-countdown__unit--seconds", description: "Countdown: which unit" },
    { selector: ".c-countdown__number", description: "Countdown: a number" },
    { selector: ".c-countdown__name", description: "Countdown: a unit's name under its number" },
    { selector: ".c-countdown__pause", description: "Countdown: the Pause button" },
    { selector: ".c-countdown__message", description: "Countdown: the message once the time has come" },
  ],
  css: `.c-countdown {
  display: grid;
  gap: var(--bc-space-2);
  justify-items: center;
  max-width: var(--bc-content-width);
  margin: var(--bc-space-4) auto;
  padding-inline: var(--bc-space-3);
  text-align: center;
}
.c-countdown__label,
.c-countdown__clock,
.c-countdown__message {
  margin: 0;
}
.c-countdown__label {
  font-weight: 700;
  text-transform: uppercase;
}
.c-countdown__units {
  display: flex;
  flex-wrap: wrap;
  justify-content: center;
  gap: var(--bc-space-3);
}
.c-countdown__unit {
  display: grid;
  min-width: 4ch;
}
.c-countdown__number {
  font-family: var(--bc-font-heading);
  font-weight: var(--bc-heading-weight);
  font-size: clamp(2rem, 8vw, 4rem);
  font-variant-numeric: tabular-nums;
  line-height: 1;
}
.c-countdown__name {
  color: var(--bc-color-muted-text);
  font-size: 0.875rem;
}
.c-countdown__pause {
  min-height: 44px;
  padding: var(--bc-space-1) var(--bc-space-2);
  border: 1px solid currentColor;
  border-radius: var(--bc-radius);
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 0.875rem;
  cursor: pointer;
}
.c-countdown__pause[aria-pressed="true"] {
  background: var(--bc-color-surface);
}
.c-countdown__message {
  font-family: var(--bc-font-heading);
  font-weight: var(--bc-heading-weight);
  font-size: clamp(1.5rem, 5vw, 2.5rem);
}`,
  render: Countdown,
});
