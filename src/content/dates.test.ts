import { describe, expect, it } from "vitest";
import { formatSiteDate, isoSiteDate, parseSiteDateTime, siteDateTimeValue } from "./dates";

describe("site dates", () => {
  it("reads typed times as UK time, in winter and in summer", () => {
    expect(parseSiteDateTime("2026-12-10T09:30")?.toISOString()).toBe("2026-12-10T09:30:00.000Z");
    expect(parseSiteDateTime("2026-07-01T09:30")?.toISOString()).toBe("2026-07-01T08:30:00.000Z");
  });

  it("refuses empty, malformed and impossible times", () => {
    expect(parseSiteDateTime("")).toBeNull();
    expect(parseSiteDateTime("10/12/2026")).toBeNull();
    expect(parseSiteDateTime("2026-02-30T09:00")).toBeNull();
    // Clocks jump from 01:00 to 02:00 on 29 March 2026: 01:30 never happens.
    expect(parseSiteDateTime("2026-03-29T01:30")).toBeNull();
  });

  it("shows dates as UK readers expect", () => {
    const lateEvening = new Date("2026-07-01T23:30:00Z"); // already 2 July in the UK
    expect(formatSiteDate(lateEvening)).toBe("2 July 2026");
    expect(isoSiteDate(lateEvening)).toBe("2026-07-02");
    expect(siteDateTimeValue(lateEvening)).toBe("2026-07-02T00:30");
  });
});
