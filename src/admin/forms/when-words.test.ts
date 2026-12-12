import { describe, expect, it } from "vitest";
import { whenInWords } from "./when-words";

describe("a date or time, as UK Staff read it", () => {
  it("writes a date day first, with its weekday", () => {
    expect(whenInWords("date", "2026-12-03")).toBe("Thursday 3 December 2026");
  });
  it("writes a date and time with a 24-hour time", () => {
    expect(whenInWords("datetime-local", "2027-01-09T19:30")).toBe("Saturday 9 January 2027 at 19:30");
  });
  it("writes a time in 24-hour and 12-hour forms", () => {
    expect(whenInWords("time", "20:00")).toBe("20:00 (8pm)");
    expect(whenInWords("time", "00:15")).toBe("00:15 (12:15am)");
  });
  it("writes nothing for an empty or impossible value", () => {
    expect(whenInWords("date", "")).toBe("");
    expect(whenInWords("date", "2026-02-30")).toBe("");
    expect(whenInWords("time", "25:00")).toBe("");
  });
});
