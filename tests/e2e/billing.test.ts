import { beforeAll, describe, expect, it } from "vitest";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";

/**
 * Billing against the real app, with Stripe not set up (no STRIPE_SECRET_KEY):
 * the screen shows what the Sites cost and nothing can be charged. Prices,
 * discounts, free Sites and the Stripe calls are shown in src/billing/*.test.ts.
 */
let cookie = "";

function post(path: string, form: Record<string, string> = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

describe("Billing", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
  });

  it("shows the owner what their Sites cost, ex-VAT, and that billing isn't switched on", async () => {
    const home = await send(adminHost, "/midnight-mango", { cookie });
    expect(home.body).toContain('href="/midnight-mango/billing"');
    const page = await send(adminHost, "/midnight-mango/billing", { cookie });
    expect(page.status).toBe(200);
    expect(page.body).toContain("Billing isn&#x27;t switched on yet");
    expect(page.body).toContain("plus VAT");
    expect(page.body).toContain("£12.00 per Site a month, ex-VAT");
    expect(page.body).toContain("The Undertones");
  });

  it("saves the billing period and refuses to start Checkout without Stripe", async () => {
    expect((await post("/midnight-mango/billing/interval", { interval: "year" })).headers.location).toBe("/midnight-mango/billing?interval=1");
    expect((await send(adminHost, "/midnight-mango/billing", { cookie })).body).toContain("Price per Site, per year");
    expect((await post("/midnight-mango/billing/interval", { interval: "fortnight" })).headers.location).toBe("/midnight-mango/billing?error=billing-interval-invalid&field=interval");
    expect((await post("/midnight-mango/billing/interval", { interval: "month" })).headers.location).toBe("/midnight-mango/billing?interval=1");
    expect((await post("/midnight-mango/billing/checkout")).headers.location).toBe("/midnight-mango/billing?error=billing-not-configured");
    expect((await send(adminHost, "/midnight-mango/billing/interval", { form: { interval: "year" }, cookie, origin: "https://evil.example" })).status).toBe(403);
  });

  it("keeps the screen from people who aren't signed in", async () => {
    const page = await send(adminHost, "/midnight-mango/billing");
    expect(page.status).not.toBe(200);
  });

  it("hides the webhook and the daily job until they are set up", async () => {
    expect((await send(adminHost, "/_stripe/webhook", { method: "POST", form: {} })).status).toBe(404);
    expect((await send(adminHost, "/_jobs/billing-sync")).status).toBe(404);
  });
});
