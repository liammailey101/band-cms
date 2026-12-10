import Stripe from "stripe";
import { PRICE_LOOKUP_KEYS } from "../src/billing/gateway";
import { stripeTiers } from "../src/billing/pricing";

/**
 * One-off Stripe set-up (test mode first): the "Band CMS Site" product and its
 * monthly and yearly volume-priced prices, found later by lookup key. Run
 * again safely: prices that exist are left alone.
 */
const key = process.env.STRIPE_SECRET_KEY;
if (!key) throw new Error("STRIPE_SECRET_KEY is not set");
const stripe = new Stripe(key);

const existing = await stripe.prices.list({ lookup_keys: Object.values(PRICE_LOOKUP_KEYS), limit: 10 });
const product = existing.data[0]?.product ?? (await stripe.products.create({ name: "Band CMS Site", tax_code: "txcd_10103001" })).id;

for (const [interval, lookupKey] of Object.entries(PRICE_LOOKUP_KEYS) as [keyof typeof PRICE_LOOKUP_KEYS, string][]) {
  if (existing.data.some((price) => price.lookup_key === lookupKey)) {
    console.log("%s: already there", lookupKey);
    continue;
  }
  await stripe.prices.create({
    product: typeof product === "string" ? product : product.id,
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
