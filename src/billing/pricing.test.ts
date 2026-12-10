import { describe, expect, it } from "vitest";
import { quote, stripeTiers } from "./pricing";

describe("the price of a Workspace's Sites", () => {
  it("is £12 a Site a month ex-VAT", () => {
    expect(quote(1, "month")).toEqual({ kind: "priced", sites: 1, interval: "month", perSitePence: 1200, discountPercent: 0, totalPence: 1200 });
    expect(quote(9, "month")).toMatchObject({ perSitePence: 1200, totalPence: 10800 });
  });

  it("takes 10% off every Site from 10, and 20% from 50", () => {
    expect(quote(10, "month")).toMatchObject({ perSitePence: 1080, discountPercent: 10, totalPence: 10800 });
    expect(quote(49, "month")).toMatchObject({ perSitePence: 1080, discountPercent: 10 });
    expect(quote(50, "month")).toMatchObject({ perSitePence: 960, discountPercent: 20, totalPence: 48000 });
    expect(quote(150, "month")).toMatchObject({ perSitePence: 960, totalPence: 144000 });
  });

  it("gives two months free when paid yearly", () => {
    expect(quote(1, "year")).toMatchObject({ perSitePence: 12000, totalPence: 12000 });
    expect(quote(10, "year")).toMatchObject({ perSitePence: 10800, discountPercent: 10, totalPence: 108000 });
    expect(quote(50, "year")).toMatchObject({ perSitePence: 9600 });
  });

  it("is nothing with no billable Sites, and agreed by hand above 150", () => {
    expect(quote(0, "month")).toMatchObject({ kind: "priced", totalPence: 0 });
    expect(quote(151, "month")).toEqual({ kind: "custom", sites: 151, interval: "month" });
  });

  it("gives Stripe the same prices as volume tiers", () => {
    expect(stripeTiers("month")).toEqual([
      { up_to: 9, unit_amount: 1200 },
      { up_to: 49, unit_amount: 1080 },
      { up_to: "inf", unit_amount: 960 },
    ]);
    expect(stripeTiers("year")).toEqual([
      { up_to: 9, unit_amount: 12000 },
      { up_to: 49, unit_amount: 10800 },
      { up_to: "inf", unit_amount: 9600 },
    ]);
  });
});
