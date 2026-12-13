import { describe, expect, it } from "vitest";
import { parseSiteDateTime } from "../content/dates";
import { spokenTimeLeft, timeLeft, unitsDownTo } from "./countdown-time";

const at = (value: string) => parseSiteDateTime(value)!.getTime();
const all = unitsDownTo("seconds");

describe("the time a Countdown shows", () => {
  it("counts days, hours, minutes and seconds to a UK time", () => {
    expect(timeLeft(at("2027-01-02T10:30"), at("2027-01-01T09:00"), all)).toEqual([
      { unit: "days", value: 1 },
      { unit: "hours", value: 1 },
      { unit: "minutes", value: 30 },
      { unit: "seconds", value: 0 },
    ]);
  });

  it("counts the time that passes across the clocks going forward and back", () => {
    // Clocks go forward at 01:00 on 28 March 2027: midday to midday is 23 hours.
    expect(timeLeft(at("2027-03-28T12:00"), at("2027-03-27T12:00"), unitsDownTo("hours"))).toEqual([
      { unit: "days", value: 0 },
      { unit: "hours", value: 23 },
    ]);
    // And back at 02:00 on 31 October 2027: 25 hours.
    expect(timeLeft(at("2027-10-31T12:00"), at("2027-10-30T12:00"), unitsDownTo("hours"))).toEqual([
      { unit: "days", value: 1 },
      { unit: "hours", value: 1 },
    ]);
    // A UK time in summer is an hour before the same clock time in UTC.
    expect(at("2027-06-01T20:00")).toBe(Date.parse("2027-06-01T19:00:00Z"));
  });

  it("rounds the smallest unit up, so it never reads zero before the time", () => {
    const target = at("2027-01-01T12:00");
    expect(timeLeft(target, target - 500, all)).toEqual([
      { unit: "days", value: 0 },
      { unit: "hours", value: 0 },
      { unit: "minutes", value: 0 },
      { unit: "seconds", value: 1 },
    ]);
    expect(timeLeft(target, target - 60 * 60_000 + 1, unitsDownTo("days"))).toEqual([{ unit: "days", value: 1 }]);
  });

  it("is over at the target and after it", () => {
    const target = at("2027-01-01T12:00");
    expect(timeLeft(target, target, all)).toBeNull();
    expect(timeLeft(target, target + 1, all)).toBeNull();
    expect(spokenTimeLeft(target, target, all)).toBeNull();
  });

  it("tells screen readers the time to the minute, without leading zeros", () => {
    const target = at("2027-01-03T12:00");
    expect(spokenTimeLeft(target, at("2027-01-01T08:55") + 30_000, all)).toBe("2 days, 3 hours and 5 minutes");
    expect(spokenTimeLeft(target, at("2027-01-03T11:00"), all)).toBe("1 hour");
    expect(spokenTimeLeft(target, at("2027-01-03T10:58"), all)).toBe("1 hour and 2 minutes");
    expect(spokenTimeLeft(target, target - 20_000, all)).toBe("less than a minute");
    expect(spokenTimeLeft(target, at("2027-01-01T08:55"), unitsDownTo("days"))).toBe("3 days");
  });
});
