import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { AI_CREATOR_LOOKUP_KEY, makeStripeGateway, stripeGateway } from "./gateway";

const SECRET = "whsec_test_secret";

function signed(event: object) {
  const body = JSON.stringify(event);
  return { body, signature: new Stripe("sk_test_x").webhooks.generateTestHeaderString({ payload: body, secret: SECRET }) };
}

describe("the Stripe gateway", () => {
  beforeEach(() => {
    process.env.STRIPE_SECRET_KEY = "sk_test_x";
    process.env.STRIPE_WEBHOOK_SECRET = SECRET;
  });
  afterEach(() => {
    delete process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_WEBHOOK_SECRET;
  });

  it("asks Stripe Tax to add VAT at Checkout, collecting the address and any VAT number it needs", async () => {
    const sent: { url: string; body: string }[] = [];
    const answer = (url: string) =>
      url.includes("/v1/prices") ? { object: "list", data: [{ id: "price_month" }], has_more: false } : { id: "cs_1", url: "https://checkout.stripe.test/c/1" };
    const fetchFn = (async (url: string, init?: RequestInit) => {
      sent.push({ url: String(url), body: String(init?.body ?? "") });
      return new Response(JSON.stringify(answer(String(url))), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const gateway = makeStripeGateway(new Stripe("sk_test_x", { httpClient: Stripe.createFetchHttpClient(fetchFn), maxNetworkRetries: 0 }));
    const url = await gateway.checkoutUrl({ customerId: "cus_1", workspaceId: "ws-1", interval: "month", quantity: 3, plusQuantity: 0, proQuantity: 0, discountPercent: 0, successUrl: "https://a.test/ok", cancelUrl: "https://a.test/no" });
    expect(url).toBe("https://checkout.stripe.test/c/1");
    const checkout = new URLSearchParams(sent.find((call) => call.url.includes("/v1/checkout/sessions"))!.body);
    expect(checkout.get("automatic_tax[enabled]")).toBe("true");
    expect(checkout.get("billing_address_collection")).toBe("required");
    expect(checkout.get("tax_id_collection[enabled]")).toBe("true");
    expect(checkout.get("customer_update[address]")).toBe("auto");
    expect(checkout.get("line_items[0][quantity]")).toBe("3");
  });

  it("bills Plus and Pro Sites again as their Plan's add-on at the volume discount, and drops an add-on when none are left", async () => {
    const sent: { url: string; method: string; body: string }[] = [];
    const answer = (url: string) => {
      if (url.includes("/v1/prices")) {
        const key = new URL(url).searchParams.get("lookup_keys[0]");
        return { object: "list", data: [{ id: `price_${key}` }], has_more: false };
      }
      if (url.includes("/v1/subscriptions/sub_1") && !sent.at(-1)!.body)
        return { id: "sub_1", object: "subscription", items: { data: [{ id: "si_sites", price: { lookup_key: "bandcms-site-month" } }, { id: "si_plus", price: { lookup_key: "bandcms-plus-month-d0" } }] } };
      return { id: "cs_1", url: "https://checkout.stripe.test/c/1" };
    };
    const fetchFn = (async (url: string, init?: RequestInit) => {
      sent.push({ url: String(url), method: init?.method ?? "GET", body: String(init?.body ?? "") });
      return new Response(JSON.stringify(answer(String(url))), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const gateway = makeStripeGateway(new Stripe("sk_test_x", { httpClient: Stripe.createFetchHttpClient(fetchFn), maxNetworkRetries: 0 }));

    await gateway.checkoutUrl({ customerId: "cus_1", workspaceId: "ws-1", interval: "month", quantity: 12, plusQuantity: 2, proQuantity: 1, discountPercent: 10, successUrl: "https://a.test/ok", cancelUrl: "https://a.test/no" });
    const checkout = new URLSearchParams(sent.find((call) => call.url.includes("/v1/checkout/sessions"))!.body);
    expect([checkout.get("line_items[0][price]"), checkout.get("line_items[0][quantity]")]).toEqual(["price_bandcms-site-month", "12"]);
    expect([checkout.get("line_items[1][price]"), checkout.get("line_items[1][quantity]")]).toEqual(["price_bandcms-plus-month-d10", "2"]);
    expect([checkout.get("line_items[2][price]"), checkout.get("line_items[2][quantity]")]).toEqual(["price_bandcms-pro-month-d10", "1"]);
    expect(checkout.get("line_items[0][addOn]")).toBeNull();

    await gateway.setSubscription({ subscriptionId: "sub_1", interval: "month", quantity: 3, plusQuantity: 0, proQuantity: 1, discountPercent: 0 });
    const update = new URLSearchParams(sent.filter((call) => call.url.endsWith("/v1/subscriptions/sub_1") && call.method === "POST").at(-1)!.body);
    expect([update.get("items[0][id]"), update.get("items[0][quantity]")]).toEqual(["si_sites", "3"]);
    // Pro is new on the subscription, so it has no item yet; Plus has none left, so its item goes.
    expect([update.get("items[1][id]"), update.get("items[1][price]"), update.get("items[1][quantity]")]).toEqual([null, "price_bandcms-pro-month-d0", "1"]);
    expect([update.get("items[2][id]"), update.get("items[2][deleted]")]).toEqual(["si_plus", "true"]);
  });

  it("takes a one-off payment, such as the AI site creator, on a Checkout page with VAT added", async () => {
    const sent: { url: string; body: string }[] = [];
    const answer = (url: string) =>
      url.includes("/v1/prices") ? { object: "list", data: [{ id: "price_creator" }], has_more: false } : { id: "cs_pay", url: "https://checkout.stripe.test/c/pay" };
    const fetchFn = (async (url: string, init?: RequestInit) => {
      sent.push({ url: String(url), body: String(init?.body ?? "") });
      return new Response(JSON.stringify(answer(String(url))), { status: 200, headers: { "content-type": "application/json" } });
    }) as typeof fetch;
    const gateway = makeStripeGateway(new Stripe("sk_test_x", { httpClient: Stripe.createFetchHttpClient(fetchFn), maxNetworkRetries: 0 }));
    const made = await gateway.paymentUrl({ customerId: "cus_1", workspaceId: "ws-1", lookupKey: AI_CREATOR_LOOKUP_KEY, successUrl: "https://a.test/ok", cancelUrl: "https://a.test/no" });
    expect(made).toEqual({ checkoutId: "cs_pay", url: "https://checkout.stripe.test/c/pay" });
    expect(new URL(sent[0].url).searchParams.get("lookup_keys[0]")).toBe("bandcms-ai-creator");
    const checkout = new URLSearchParams(sent.find((call) => call.url.includes("/v1/checkout/sessions"))!.body);
    expect(checkout.get("mode")).toBe("payment");
    expect(checkout.get("customer")).toBe("cus_1");
    expect([checkout.get("line_items[0][price]"), checkout.get("line_items[0][quantity]")]).toEqual(["price_creator", "1"]);
    expect(checkout.get("automatic_tax[enabled]")).toBe("true");
    expect(checkout.get("invoice_creation[enabled]")).toBe("true");
  });

  it("reads a paid one-off Checkout from a signed webhook call, and leaves an unpaid one alone", () => {
    const gateway = stripeGateway()!;
    const paid = signed({
      id: "evt_4",
      object: "event",
      type: "checkout.session.completed",
      data: { object: { id: "cs_pay", object: "checkout.session", mode: "payment", payment_status: "paid", client_reference_id: "ws-1", customer: "cus_1" } },
    });
    expect(gateway.parseEvent(paid.body, paid.signature)).toEqual({ type: "payment-completed", checkoutId: "cs_pay" });
    const later = signed({
      id: "evt_5",
      object: "event",
      type: "checkout.session.async_payment_succeeded",
      data: { object: { id: "cs_pay", object: "checkout.session", mode: "payment", payment_status: "paid" } },
    });
    expect(gateway.parseEvent(later.body, later.signature)).toEqual({ type: "payment-completed", checkoutId: "cs_pay" });
    const unpaid = signed({
      id: "evt_6",
      object: "event",
      type: "checkout.session.completed",
      data: { object: { id: "cs_pay", object: "checkout.session", mode: "payment", payment_status: "unpaid" } },
    });
    expect(gateway.parseEvent(unpaid.body, unpaid.signature)).toEqual({ type: "ignored" });
  });

  it("is off until STRIPE_SECRET_KEY is set", () => {
    delete process.env.STRIPE_SECRET_KEY;
    expect(stripeGateway()).toBeNull();
  });

  it("reads a finished Checkout and subscription changes from signed webhook calls", () => {
    const gateway = stripeGateway()!;
    const checkout = signed({
      id: "evt_1",
      object: "event",
      type: "checkout.session.completed",
      data: { object: { object: "checkout.session", mode: "subscription", client_reference_id: "ws-1", customer: "cus_1", subscription: "sub_1" } },
    });
    expect(gateway.parseEvent(checkout.body, checkout.signature)).toEqual({ type: "checkout-completed", workspaceId: "ws-1", customerId: "cus_1", subscriptionId: "sub_1" });
    const updated = signed({
      id: "evt_2",
      object: "event",
      type: "customer.subscription.updated",
      data: { object: { object: "subscription", id: "sub_1", customer: "cus_1", status: "past_due", items: { data: [{ price: { lookup_key: "bandcms-site-year" } }] } } },
    });
    expect(gateway.parseEvent(updated.body, updated.signature)).toEqual({ type: "subscription-changed", subscriptionId: "sub_1", customerId: "cus_1", status: "past_due", interval: "year", at: expect.any(Date) });
    const other = signed({ id: "evt_3", object: "event", type: "invoice.paid", data: { object: {} } });
    expect(gateway.parseEvent(other.body, other.signature)).toEqual({ type: "ignored" });
  });

  it("refuses a call whose signature doesn't check out", () => {
    const gateway = stripeGateway()!;
    const { body } = signed({ id: "evt_1", object: "event", type: "invoice.paid", data: { object: {} } });
    expect(() => gateway.parseEvent(body, "t=1,v1=nope")).toThrow();
    expect(() => gateway.parseEvent(body.replace("invoice", "x"), signed({ a: 1 }).signature)).toThrow();
  });
});
