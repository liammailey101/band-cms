import { describe, expect, it } from "vitest";
import { addOnPence, DISCOUNTS, quote, stripeTiers } from "./pricing";

const standard = (sites: number) => ({ standard: sites, plus: 0, pro: 0 });
const line = (q: ReturnType<typeof quote>, plan: "standard" | "plus" | "pro") => (q.kind === "priced" ? q.lines.find((l) => l.plan === plan) : undefined);

describe("the price of a Workspace's Sites", () => {
  it("is £12 a Site a month ex-VAT on Standard, £17 on Plus and £22 on Pro", () => {
    expect(quote({ standard: 1, plus: 0, pro: 0 }, "month")).toEqual({
      kind: "priced",
      sites: 1,
      interval: "month",
      discountPercent: 0,
      lines: [
        { plan: "standard", sites: 1, perSitePence: 1200, totalPence: 1200 },
        { plan: "plus", sites: 0, perSitePence: 1700, totalPence: 0 },
        { plan: "pro", sites: 0, perSitePence: 2200, totalPence: 0 },
      ],
      totalPence: 1200,
    });
    expect(quote({ standard: 7, plus: 2, pro: 0 }, "month")).toMatchObject({ sites: 9, discountPercent: 0, totalPence: 7 * 1200 + 2 * 1700 });
    expect(quote({ standard: 1, plus: 1, pro: 2 }, "month")).toMatchObject({ sites: 4, totalPence: 1200 + 1700 + 2 * 2200 });
  });

  it("takes 10% off every Site from 10, and 20% from 50, counting every Plan together", () => {
    const mixed = quote({ standard: 7, plus: 2, pro: 1 }, "month");
    expect(mixed).toMatchObject({ sites: 10, discountPercent: 10, totalPence: 7 * 1080 + 2 * 1530 + 1980 });
    expect(line(mixed, "plus")).toMatchObject({ perSitePence: 1530 });
    expect(quote(standard(49), "month")).toMatchObject({ discountPercent: 10 });
    expect(quote({ standard: 0, plus: 50, pro: 0 }, "month")).toMatchObject({ discountPercent: 20, totalPence: 50 * 1360 });
    expect(line(quote(standard(150), "month"), "standard")).toMatchObject({ perSitePence: 960, totalPence: 144000 });
  });

  it("gives two months free when paid yearly", () => {
    expect(line(quote(standard(1), "year"), "standard")).toMatchObject({ perSitePence: 12000 });
    expect(line(quote({ standard: 0, plus: 1, pro: 0 }, "year"), "plus")).toMatchObject({ perSitePence: 17000 });
    expect(quote(standard(10), "year")).toMatchObject({ discountPercent: 10, totalPence: 108000 });
  });

  it("is nothing with no billed Sites, and agreed by hand above 150", () => {
    expect(quote(standard(0), "month")).toMatchObject({ kind: "priced", totalPence: 0 });
    expect(quote({ standard: 100, plus: 51, pro: 0 }, "month")).toEqual({ kind: "custom", sites: 151, interval: "month" });
  });

  it("gives Stripe the Standard price as volume tiers, and a Plus add-on per discount", () => {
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
    expect(DISCOUNTS).toEqual([0, 10, 20]);
    expect(DISCOUNTS.map((d) => addOnPence("plus", "month", d))).toEqual([500, 450, 400]);
    expect(addOnPence("plus", "year", 10)).toBe(4500);
    expect(DISCOUNTS.map((d) => addOnPence("pro", "month", d))).toEqual([1000, 900, 800]);
  });

  it("charges Stripe's two parts the same as the quote", () => {
    for (const [s, p, r] of [[3, 2, 1], [8, 4, 0], [20, 25, 15]]) {
      for (const interval of ["month", "year"] as const) {
        const q = quote({ standard: s, plus: p, pro: r }, interval);
        if (q.kind !== "priced") throw new Error("priced");
        const tier = stripeTiers(interval).find((t) => t.up_to === "inf" || s + p + r <= t.up_to)!;
        expect((s + p + r) * tier.unit_amount + p * addOnPence("plus", interval, q.discountPercent) + r * addOnPence("pro", interval, q.discountPercent)).toBe(q.totalPence);
      }
    }
  });
});
