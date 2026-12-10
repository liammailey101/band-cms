import Stripe from "stripe";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { stripeGateway } from "./gateway";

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
    expect(gateway.parseEvent(updated.body, updated.signature)).toEqual({ type: "subscription-changed", subscriptionId: "sub_1", customerId: "cus_1", status: "past_due", interval: "year" });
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
