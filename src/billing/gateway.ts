import Stripe from "stripe";
import type { BillingInterval } from "./pricing";

/** What a subscription bills: every billed Site, and the Plus Sites again as the Plus add-on at the volume discount. */
export type SubscriptionLines = { interval: BillingInterval; quantity: number; plusQuantity: number; discountPercent: number };

/**
 * What billing needs from Stripe, so the rest of the app (and its tests)
 * never talks to Stripe directly. `stripeGateway()` is the real one; it is
 * null until STRIPE_SECRET_KEY is set, and billing screens say so.
 */
export type BillingGateway = {
  createCustomer(input: { name: string; workspaceId: string }): Promise<string>;
  /** A Stripe Checkout page where the owner adds payment details and starts the subscription. */
  checkoutUrl(input: SubscriptionLines & { customerId: string; workspaceId: string; successUrl: string; cancelUrl: string }): Promise<string>;
  /** A Stripe Checkout page taking one payment for one of the prices below, such as the AI site creator; `checkoutId` names it in the webhook call. */
  paymentUrl(input: { customerId: string; workspaceId: string; lookupKey: string; successUrl: string; cancelUrl: string }): Promise<{ checkoutId: string; url: string }>;
  /** Stripe's billing portal: payment details, invoices, cancelling. */
  portalUrl(input: { customerId: string; returnUrl: string }): Promise<string>;
  /** Bill these Sites at this interval from now on, prorated. */
  setSubscription(input: SubscriptionLines & { subscriptionId: string }): Promise<void>;
  /** A webhook call checked against STRIPE_WEBHOOK_SECRET, as the event billing acts on; throws when the signature is wrong. */
  parseEvent(body: string, signature: string): BillingEvent;
};

export type BillingEvent =
  | { type: "checkout-completed"; workspaceId: string; customerId: string; subscriptionId: string }
  | { type: "payment-completed"; checkoutId: string }
  | { type: "subscription-changed"; subscriptionId: string; customerId: string | null; status: string; interval: BillingInterval | null }
  | { type: "ignored" };

/** The Stripe prices billing uses, found by lookup key; `npm run billing:setup` makes them. Every billed Site, volume-tiered: */
export const PRICE_LOOKUP_KEYS: Record<BillingInterval, string> = { month: "bandcms-site-month", year: "bandcms-site-year" };
/** The AI site creator, £149 once per Site (#215). */
export const AI_CREATOR_LOOKUP_KEY = "bandcms-ai-creator";
/** The Plus add-on, one price per interval and discount (src/billing/pricing.ts: plusAddOnPence). */
export const plusLookupKey = (interval: BillingInterval, discountPercent: number) => `bandcms-plus-${interval}-d${discountPercent}`;
const isPlusLookupKey = (key: string | null | undefined) => Boolean(key?.startsWith("bandcms-plus-"));

const intervalOfLookupKey = (key: string | null | undefined): BillingInterval | null =>
  key === PRICE_LOOKUP_KEYS.month ? "month" : key === PRICE_LOOKUP_KEYS.year ? "year" : null;

let made: { key: string; gateway: BillingGateway } | null = null;

/** The real gateway (one per secret key, so price ids are looked up once), or null when Stripe isn't configured. */
export function stripeGateway(): BillingGateway | null {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) return null;
  if (made?.key !== key) made = { key, gateway: makeStripeGateway(new Stripe(key)) };
  return made.gateway;
}

/** The gateway over one Stripe client; exported so tests can give it a client that answers locally. */
export function makeStripeGateway(stripe: Stripe): BillingGateway {
  const prices = new Map<string, string>();
  async function priceId(lookupKey: string) {
    const known = prices.get(lookupKey);
    if (known) return known;
    const found = await stripe.prices.list({ lookup_keys: [lookupKey], active: true, limit: 1 });
    const id = found.data[0]?.id;
    if (!id) throw new Error(`Stripe has no active price "${lookupKey}": run npm run billing:setup`);
    prices.set(lookupKey, id);
    return id;
  }
  /** The subscription's lines as Checkout takes them: the Plus add-on only when there are Plus Sites. */
  async function lineItems({ interval, quantity, plusQuantity, discountPercent }: SubscriptionLines) {
    const lines = [{ price: await priceId(PRICE_LOOKUP_KEYS[interval]), quantity }];
    if (plusQuantity > 0) lines.push({ price: await priceId(plusLookupKey(interval, discountPercent)), quantity: plusQuantity });
    return lines;
  }
  return {
    async createCustomer({ name, workspaceId }) {
      const customer = await stripe.customers.create({ name, metadata: { workspaceId } });
      return customer.id;
    },
    async checkoutUrl({ customerId, workspaceId, successUrl, cancelUrl, ...lines }) {
      const session = await stripe.checkout.sessions.create({
        mode: "subscription",
        customer: customerId,
        client_reference_id: workspaceId,
        line_items: await lineItems(lines),
        subscription_data: { metadata: { workspaceId } },
        // VAT by Stripe Tax (LL, Dec 10): prices are ex-VAT; Stripe adds UK VAT, or none under the reverse charge
        // for overseas businesses that give a VAT number. Needs an address, and Stripe Tax switched on in the account.
        automatic_tax: { enabled: true },
        billing_address_collection: "required",
        tax_id_collection: { enabled: true },
        customer_update: { address: "auto", name: "auto" },
        success_url: successUrl,
        cancel_url: cancelUrl,
      });
      if (!session.url) throw new Error("Stripe Checkout gave no address");
      return session.url;
    },
    async paymentUrl({ customerId, workspaceId, lookupKey, successUrl, cancelUrl }) {
      const session = await stripe.checkout.sessions.create({
        mode: "payment",
        customer: customerId,
        client_reference_id: workspaceId,
        line_items: [{ price: await priceId(lookupKey), quantity: 1 }],
        // As for subscriptions: ex-VAT prices with VAT added by Stripe Tax, and an invoice to keep.
        automatic_tax: { enabled: true },
        billing_address_collection: "required",
        tax_id_collection: { enabled: true },
        customer_update: { address: "auto", name: "auto" },
        invoice_creation: { enabled: true },
        success_url: successUrl,
        cancel_url: cancelUrl,
      });
      if (!session.url) throw new Error("Stripe Checkout gave no address");
      return { checkoutId: session.id, url: session.url };
    },
    async portalUrl({ customerId, returnUrl }) {
      return (await stripe.billingPortal.sessions.create({ customer: customerId, return_url: returnUrl })).url;
    },
    async setSubscription({ subscriptionId, ...lines }) {
      const subscription = await stripe.subscriptions.retrieve(subscriptionId);
      const plusItem = subscription.items.data.find((item) => isPlusLookupKey(item.price.lookup_key));
      const siteItem = subscription.items.data.find((item) => item !== plusItem);
      const [sitesLine, plusLine] = await lineItems(lines);
      const items: Stripe.SubscriptionUpdateParams.Item[] = [{ id: siteItem?.id, ...sitesLine }];
      if (plusLine) items.push({ id: plusItem?.id, ...plusLine });
      else if (plusItem) items.push({ id: plusItem.id, deleted: true });
      await stripe.subscriptions.update(subscriptionId, { items, proration_behavior: "create_prorations" });
    },
    parseEvent(body, signature) {
      const secret = process.env.STRIPE_WEBHOOK_SECRET;
      if (!secret) throw new Error("STRIPE_WEBHOOK_SECRET is not set");
      const event = stripe.webhooks.constructEvent(body, signature, secret);
      if (event.type === "checkout.session.completed") {
        const session = event.data.object;
        const workspaceId = session.client_reference_id;
        const customerId = typeof session.customer === "string" ? session.customer : session.customer?.id;
        const subscriptionId = typeof session.subscription === "string" ? session.subscription : session.subscription?.id;
        if (session.mode === "payment") return session.payment_status === "paid" ? { type: "payment-completed", checkoutId: session.id } : { type: "ignored" };
        if (session.mode === "subscription" && workspaceId && customerId && subscriptionId) return { type: "checkout-completed", workspaceId, customerId, subscriptionId };
      }
      // A payment by bank transfer or the like finishes after the Checkout does.
      if (event.type === "checkout.session.async_payment_succeeded" && event.data.object.mode === "payment") return { type: "payment-completed", checkoutId: event.data.object.id };
      if (event.type === "customer.subscription.updated" || event.type === "customer.subscription.deleted" || event.type === "customer.subscription.created") {
        const subscription = event.data.object;
        const customerId = typeof subscription.customer === "string" ? subscription.customer : (subscription.customer?.id ?? null);
        const siteItem = subscription.items.data.find((item) => !isPlusLookupKey(item.price.lookup_key));
        return { type: "subscription-changed", subscriptionId: subscription.id, customerId, status: subscription.status, interval: intervalOfLookupKey(siteItem?.price.lookup_key) };
      }
      return { type: "ignored" };
    },
  };
}
