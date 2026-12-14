/**
 * What a Workspace pays (CONTEXT.md: Billed Site, Plan): each billed Site
 * at its Plan's price a month, ex-VAT, Standard £12, Plus £17 or Pro £22. Every Site
 * costs 10% less once there are 10 billed Sites, 20% less from 50, counting
 * every billed Site whatever its Plan (volume pricing: the rate applies to
 * all of them); above 150 the price is agreed by hand. Paying yearly costs
 * ten months, so two are free. Sites marked free for a period don't count.
 */

export const BILLING_INTERVALS = ["month", "year"] as const;
export type BillingInterval = (typeof BILLING_INTERVALS)[number];
export const isBillingInterval = (value: string): value is BillingInterval => (BILLING_INTERVALS as readonly string[]).includes(value);

export const PLANS = ["standard", "plus", "pro"] as const;
export type Plan = (typeof PLANS)[number];
export const isPlan = (value: string): value is Plan => (PLANS as readonly string[]).includes(value);
export const PLAN_NAMES: Record<Plan, string> = { standard: "Standard", plus: "Plus", pro: "Pro" };
/** The Plans billed as an add-on on top of the Standard price (src/billing/gateway.ts). */
export const ADD_ON_PLANS = ["plus", "pro"] as const satisfies readonly Plan[];
export type AddOnPlan = (typeof ADD_ON_PLANS)[number];

/** Billed Sites on each Plan. */
export type BilledSites = Record<Plan, number>;

export type PlanLine = { plan: Plan; sites: number; perSitePence: number; totalPence: number };

export type Quote =
  | { kind: "priced"; sites: number; interval: BillingInterval; discountPercent: number; lines: PlanLine[]; totalPence: number }
  | { kind: "custom"; sites: number; interval: BillingInterval };

/** A Site a month on each Plan, before discounts. */
export const PLAN_PENCE_PER_SITE_MONTH: Record<Plan, number> = { standard: 1200, plus: 1700, pro: 2200 };
/** The most Sites priced automatically; more and the price is agreed with us. */
export const MAX_PRICED_SITES = 150;

/** AI site creator steps a Site on Pro gets each UK calendar month, not carried over (#216). */
export const PRO_STEPS_PER_MONTH = 30;

/** The AI site creator, once per Site, ex-VAT (#215): no volume discount. */
export const AI_CREATOR_PENCE = 14900;
/** A step pack (#217): this many more AI steps for one Site, on any Plan, ex-VAT, no volume discount. */
export const STEP_PACK_PENCE = 1000;
export const STEP_PACK_STEPS = 25;
/** Volume discounts, highest first: from this many billed Sites, every Site costs this much less. */
export const VOLUME_DISCOUNTS = [
  { fromSites: 50, percent: 20 },
  { fromSites: 10, percent: 10 },
] as const;
/** A year costs this many months. */
const MONTHS_PAID_PER_YEAR = 10;

const totalSites = (billed: BilledSites) => PLANS.reduce((sum, plan) => sum + billed[plan], 0);

/** The volume discount for this many billed Sites, all Plans together. */
export const discountFor = (sites: number) => VOLUME_DISCOUNTS.find((tier) => sites >= tier.fromSites)?.percent ?? 0;

/** One Site's price for a period, before or after a discount. */
function sitePence(monthPence: number, interval: BillingInterval, discountPercent: number) {
  const monthly = (monthPence * (100 - discountPercent)) / 100;
  return interval === "year" ? monthly * MONTHS_PAID_PER_YEAR : monthly;
}

/** The bill for these billed Sites, per month or per year. */
export function quote(billed: BilledSites, interval: BillingInterval): Quote {
  const sites = totalSites(billed);
  if (sites > MAX_PRICED_SITES) return { kind: "custom", sites, interval };
  const discountPercent = discountFor(sites);
  const lines = PLANS.map((plan) => {
    const perSitePence = sitePence(PLAN_PENCE_PER_SITE_MONTH[plan], interval, discountPercent);
    return { plan, sites: billed[plan], perSitePence, totalPence: perSitePence * billed[plan] };
  });
  return { kind: "priced", sites, interval, discountPercent, lines, totalPence: lines.reduce((sum, line) => sum + line.totalPence, 0) };
}

/**
 * Stripe bills this in parts: every billed Site on the Standard price,
 * volume-tiered (so the tier counts all Plans), and each Plus or Pro Site
 * again on its Plan's add-on, the difference from Standard at the same discount
 * (one Stripe price per discount, as its quantity alone can't pick the tier).
 */
export function stripeTiers(interval: BillingInterval): { up_to: number | "inf"; unit_amount: number }[] {
  const ascending = [...VOLUME_DISCOUNTS].reverse();
  const starts = [1, ...ascending.map((tier) => tier.fromSites)];
  return starts.map((from, i) => {
    const next = starts[i + 1];
    return { up_to: next ? next - 1 : "inf", unit_amount: sitePence(PLAN_PENCE_PER_SITE_MONTH.standard, interval, discountFor(from)) };
  });
}

/** Every discount a bill can have, none first. */
export const DISCOUNTS: readonly number[] = [0, ...[...VOLUME_DISCOUNTS].reverse().map((tier) => tier.percent)];

/** A Plan's add-on for one Site at a discount: what the Plan costs over Standard. */
export const addOnPence = (plan: AddOnPlan, interval: BillingInterval, discountPercent: number) =>
  sitePence(PLAN_PENCE_PER_SITE_MONTH[plan] - PLAN_PENCE_PER_SITE_MONTH.standard, interval, discountPercent);

/** Pence as pounds, for screens: "£1,080.00". */
export function formatPounds(pence: number) {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);
}
