import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseSiteDateTime } from "../content/dates";
import { Countdown, countdownComponent } from "./countdown";

const settings = { date: "2027-03-28", time: "12:00", label: "Out in", units: "seconds" as const, after: "message" as const, afterMessage: "Out now" };
const now = (value: string) => ({ now: parseSiteDateTime(value)!.getTime() });

describe("the Countdown Component", () => {
  it("renders the time left on the server, for screen readers to the minute and never as a live region", () => {
    const html = renderToStaticMarkup(<Countdown {...settings} data={now("2027-03-26T10:59")} media={() => null} slots={[]} />);
    // The clocks go forward in between: 2 days, 1 hour and 1 minute pass.
    expect(html).toContain('<p class="c-countdown__label">Out in</p>');
    expect(html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ")).toContain("2 days 00 hours 01 minute 00 seconds 2 days and 1 minute left");
    expect(html).not.toContain("aria-live");
    expect(html).not.toContain('role="timer"');
    // The Pause button comes with the script that ticks.
    expect(html).not.toContain("c-countdown__pause");
  });

  it("shows its message, or nothing, once the time has come", () => {
    expect(renderToStaticMarkup(<Countdown {...settings} data={now("2027-03-28T12:00")} media={() => null} slots={[]} />)).toContain(
      '<p class="c-countdown__message">Out now</p>',
    );
    expect(renderToStaticMarkup(<Countdown {...settings} after="hide" data={now("2027-03-28T12:01")} media={() => null} slots={[]} />)).toBe("");
  });

  it("refuses a time the UK clocks skip", () => {
    expect(countdownComponent.schema.safeParse({ ...settings, time: "01:30" }).success).toBe(false);
    expect(countdownComponent.schema.safeParse(settings).success).toBe(true);
  });
});
