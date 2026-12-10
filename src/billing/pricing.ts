/**
 * What a Workspace pays (CONTEXT.md: Billed Site): £12 a Site a month,
 * ex-VAT. Every Site costs 10% less once there are 10, 20% less from 50
 * (volume pricing: the rate applies to all of them); above 150 the price is
 * agreed by hand. Paying yearly costs ten months, so two are free. Sites
 * marked free for a period don't count.
 */

export const BILLING_INTERVALS = ["month", "year"] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];
export const isBillingInterval = (value: string): value is BillingInterval => (BILLING_INTERVALS as readonly string[]).includes(value);

export type Quote =
  | { kind: "priced"; sites: number; interval: BillingInterval; perSitePence: number; discountPercent: number; totalPence: number }
  | { kind: "custom"; sites: number; interval: BillingInterval };

export const BASE_PENCE_PER_SITE_MONTH = 1200;
/** The most Sites priced automatically; more and the price is agreed with us. */
export const MAX_PRICED_SITES = 150;
/** Volume discounts, highest first: from this many Sites, every Site costs this much less. */
export const VOLUME_DISCOUNTS = [
  { fromSites: 50, percent: 20 },
  { fromSites: 10, percent: 10 },
] as const;
/** A year costs this many months. */
const MONTHS_PAID_PER_YEAR = 10;

/** The bill for this many billed Sites, per month or per year. */
export function quote(sites: number, interval: BillingInterval): Quote {
  if (sites > MAX_PRICED_SITES) return { kind: "custom", sites, interval };
  const discountPercent = VOLUME_DISCOUNTS.find((tier) => sites >= tier.fromSites)?.percent ?? 0;
  const monthly = (BASE_PENCE_PER_SITE_MONTH * (100 - discountPercent)) / 100;
  const perSitePence = interval === "year" ? monthly * MONTHS_PAID_PER_YEAR : monthly;
  return { kind: "priced", sites, interval, perSitePence, discountPercent, totalPence: perSitePence * sites };
}

/**
 * The same prices as Stripe volume tiers (unit pence per Site), for
 * `npm run billing:setup`. Stripe's last tier is open-ended; the app never
 * bills above the priced Sites automatically.
 */
export function stripeTiers(interval: BillingInterval): { up_to: number | "inf"; unit_amount: number }[] {
  const ascending = [...VOLUME_DISCOUNTS].reverse();
  const starts = [1, ...ascending.map((tier) => tier.fromSites)];
  return starts.map((from, i) => {
    const next = starts[i + 1];
    const priced = quote(from, interval);
    return { up_to: next ? next - 1 : "inf", unit_amount: priced.kind === "priced" ? priced.perSitePence : 0 };
  });
}

/** Pence as pounds, for screens: "£1,080.00". */
export function formatPounds(pence: number) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);
}
