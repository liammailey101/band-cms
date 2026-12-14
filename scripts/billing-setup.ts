import Stripe from "stripe";
import { AI_CREATOR_LOOKUP_KEY, PRICE_LOOKUP_KEYS, plusLookupKey } from "../src/billing/gateway";
import { AI_CREATOR_PENCE } from "../src/billing/pricing";
import { BILLING_INTERVALS, DISCOUNTS, plusAddOnPence, stripeTiers } from "../src/billing/pricing";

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
const plusKeys = BILLING_INTERVALS.flatMap((interval) => DISCOUNTS.map((discount) => ({ interval, discount, lookupKey: plusLookupKey(interval, discount) })));
const existing = await stripe.prices.list({ lookup_keys: [...Object.values(PRICE_LOOKUP_KEYS), ...plusKeys.map((p) => p.lookupKey), AI_CREATOR_LOOKUP_KEY], limit: 20 });
const has = (lookupKey: string) => existing.data.some((price) => price.lookup_key === lookupKey);
const productOf = (lookupKeys: string[]) => {
  const product = existing.data.find((price) => lookupKeys.includes(price.lookup_key ?? ""))?.product;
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

const plusProduct = productOf(plusKeys.map((p) => p.lookupKey)) ?? (await stripe.products.create({ name: "Band CMS Plus", tax_code: SITE_TAX_CODE })).id;
for (const { interval, discount, lookupKey } of plusKeys) {
  if (has(lookupKey)) {
    console.log("%s: already there", lookupKey);
    continue;
  }
  await stripe.prices.create({
    product: plusProduct,
    currency: "gbp",
    lookup_key: lookupKey,
    nickname: discount ? `Plus, ${discount}% volume discount` : "Plus",
    recurring: { interval },
    unit_amount: plusAddOnPence(interval, discount),
    tax_behavior: "exclusive",
  });
  console.log("%s: created", lookupKey);
}

if (has(AI_CREATOR_LOOKUP_KEY)) console.log("%s: already there", AI_CREATOR_LOOKUP_KEY);
else {
  const creatorProduct = (await stripe.products.create({ name: "Band CMS AI site creator", tax_code: SITE_TAX_CODE })).id;
  await stripe.prices.create({ product: creatorProduct, currency: "gbp", lookup_key: AI_CREATOR_LOOKUP_KEY, unit_amount: AI_CREATOR_PENCE, tax_behavior: "exclusive" });
  console.log("%s: created", AI_CREATOR_LOOKUP_KEY);
}
