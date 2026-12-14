import Stripe from "stripe";
import { addOnLookupKey, AI_CREATOR_LOOKUP_KEY, PRICE_LOOKUP_KEYS, STEP_PACK_LOOKUP_KEY } from "../src/billing/gateway";
import { AI_CREATOR_PENCE, STEP_PACK_PENCE } from "../src/billing/pricing";
import { ADD_ON_PLANS, addOnPence, BILLING_INTERVALS, DISCOUNTS, PLAN_NAMES, stripeTiers } from "../src/billing/pricing";

/**
 * One-off Stripe set-up (test mode first): the "Band CMS Site" product with
 * its monthly and yearly volume-priced prices, and the "Band CMS Plus" add-on
 * with one price per interval and volume discount (src/billing/pricing.ts),
 * and the one-off "Band CMS AI site creator" (#215), all found later by lookup key. Run again safely: prices that exist are left alone.
 */
const key = process.env.STRIPE_SECRET_KEY;
if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
const stripe = new Stripe(key);

const SITE_TAX_CODE = "txcd_10103001";
const addOnKeys = ADD_ON_PLANS.flatMap((plan) =>
  BILLING_INTERVALS.flatMap((interval) => DISCOUNTS.map((discount) => ({ plan, interval, discount, lookupKey: addOnLookupKey(plan, interval, discount) }))),
);
const allKeys = [...Object.values(PRICE_LOOKUP_KEYS), ...addOnKeys.map((p) => p.lookupKey), AI_CREATOR_LOOKUP_KEY, STEP_PACK_LOOKUP_KEY];
// Stripe looks up at most 10 lookup keys at a time.
const existing: Stripe.Price[] = [];
for (let i = 0; i < allKeys.length; i += 10) existing.push(...(await stripe.prices.list({ lookup_keys: allKeys.slice(i, i + 10), limit: 10 })).data);
const has = (lookupKey: string) => existing.some((price) => price.lookup_key === lookupKey);
const productOf = (lookupKeys: string[]) => {
  const product = existing.find((price) => lookupKeys.includes(price.lookup_key ?? ""))?.product;
  return product ? (typeof product === "string" ? product : product.id) : null;
};

const siteProduct = productOf(Object.values(PRICE_LOOKUP_KEYS)) ?? (await stripe.products.create({ name: "Band CMS Site", tax_code: SITE_TAX_CODE })).id;
for (const interval of BILLING_INTERVALS) {
  const lookupKey = PRICE_LOOKUP_KEYS[interval];
  if (has(lookupKey)) {
    console.log("%s: already there", lookupKey);
    continue;
  }
  await stripe.prices.create({
    product: siteProduct,
    currency: "gbp",
    lookup_key: lookupKey,
    recurring: { interval },
    billing_scheme: "tiered",
    tiers_mode: "volume",
    tiers: stripeTiers(interval),
    tax_behavior: "exclusive",
  });
  console.log("%s: created", lookupKey);
}

for (const addOn of ADD_ON_PLANS) {
  const keys = addOnKeys.filter((p) => p.plan === addOn);
  const product = productOf(keys.map((p) => p.lookupKey)) ?? (await stripe.products.create({ name: `Band CMS ${PLAN_NAMES[addOn]}`, tax_code: SITE_TAX_CODE })).id;
  for (const { interval, discount, lookupKey } of keys) {
    if (has(lookupKey)) {
      console.log("%s: already there", lookupKey);
      continue;
    }
    await stripe.prices.create({
      product,
      currency: "gbp",
      lookup_key: lookupKey,
      nickname: discount ? `${PLAN_NAMES[addOn]}, ${discount}% volume discount` : PLAN_NAMES[addOn],
      recurring: { interval },
      unit_amount: addOnPence(addOn, interval, discount),
      tax_behavior: "exclusive",
    });
    console.log("%s: created", lookupKey);
  }
}

/** One-off payments: the AI site creator (#215) and step packs (#217), each its own product. */
for (const { lookupKey, name, pence } of [
  { lookupKey: AI_CREATOR_LOOKUP_KEY, name: "Band CMS AI site creator", pence: AI_CREATOR_PENCE },
  { lookupKey: STEP_PACK_LOOKUP_KEY, name: "Band CMS AI steps, pack of 25", pence: STEP_PACK_PENCE },
]) {
  if (has(lookupKey)) console.log("%s: already there", lookupKey);
  else {
    const product = (await stripe.products.create({ name, tax_code: SITE_TAX_CODE })).id;
    await stripe.prices.create({ product, currency: "gbp", lookup_key: lookupKey, unit_amount: pence, tax_behavior: "exclusive" });
    console.log("%s: created", lookupKey);
  }
}
