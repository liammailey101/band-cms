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
    expect(page.body).toContain("£12.00</span> per Site a month");
    expect(page.body).toContain("The Undertones");
  });

  it("saves the billing period and refuses to start Checkout without Stripe", async () => {
    expect((await post("/midnight-mango/billing/interval", { interval: "year" })).headers.location).toBe("/midnight-mango/billing?interval=1");
    expect((await send(adminHost, "/midnight-mango/billing", { cookie })).body).toContain("Total per year, plus VAT");
    expect((await post("/midnight-mango/billing/interval", { interval: "fortnight" })).headers.location).toBe("/midnight-mango/billing?error=billing-interval-invalid&field=interval");
    expect((await post("/midnight-mango/billing/interval", { interval: "month" })).headers.location).toBe("/midnight-mango/billing?interval=1");
    expect((await post("/midnight-mango/billing/checkout")).headers.location).toBe("/midnight-mango/billing?error=billing-not-configured");
    expect((await send(adminHost, "/midnight-mango/billing/interval", { form: { interval: "year" }, cookie, origin: "https://evil.example" })).status).toBe(403);
  });

  it("puts a Site on Plus, and asks before moving it back to Standard", async () => {
    const page = await send(adminHost, "/midnight-mango/billing", { cookie });
    expect(page.body).toContain("£17.00</span> per Site a month");
    const siteId = /\/billing\/sites\/([^/"]+)\/plan"/.exec(page.body)![1];
    expect((await post("/midnight-mango/billing/plan", { site: siteId, plan: "plus" })).headers.location).toBe("/midnight-mango/billing?plan=1#sites");
    // The price depends on the volume discount, and other files' Sites (one per Base template) can reach the 10-Site tier.
    expect((await send(adminHost, "/midnight-mango/billing", { cookie })).body).toMatch(/Plus: 1 Site at £\d+\.\d\d per month/);
    expect((await post("/midnight-mango/billing/plan", { site: siteId, plan: "standard" })).headers.location).toBe(`/midnight-mango/billing/sites/${siteId}/standard`);
    const confirm = await send(adminHost, `/midnight-mango/billing/sites/${siteId}/standard`, { cookie });
    expect(confirm.status).toBe(200);
    expect(confirm.body).toContain("nothing is deleted");
    expect((await post("/midnight-mango/billing/plan", { site: siteId, plan: "standard", confirm: "1" })).headers.location).toBe("/midnight-mango/billing?plan=1#sites");
    expect((await send(adminHost, `/midnight-mango/billing/sites/${siteId}/standard`, { cookie })).status).toBe(404);
    expect((await post("/midnight-mango/billing/plan", { site: siteId, plan: "gold" })).headers.location).toBe("/midnight-mango/billing?error=plan-invalid&field=plan#sites");
  });

  it("puts a Site on Pro, lists Pro's AI steps before moving it back to Standard (#216)", async () => {
    const page = await send(adminHost, "/midnight-mango/billing", { cookie });
    expect(page.body).toContain("£22.00</span> per Site a month");
    const siteId = /\/billing\/sites\/([^/"]+)\/plan"/.exec(page.body)![1];
    expect((await post("/midnight-mango/billing/plan", { site: siteId, plan: "pro" })).headers.location).toBe("/midnight-mango/billing?plan=1#sites");
    expect((await send(adminHost, "/midnight-mango/billing", { cookie })).body).toMatch(/Pro: \d+ Sites? at £\d+\.\d\d per month/);
    expect((await post("/midnight-mango/billing/plan", { site: siteId, plan: "standard" })).headers.location).toBe(`/midnight-mango/billing/sites/${siteId}/standard`);
    const confirm = (await send(adminHost, `/midnight-mango/billing/sites/${siteId}/standard`, { cookie })).body;
    expect(confirm).toContain("30 AI site creator steps a month");
    expect(confirm).toContain("Keep Pro");
    expect((await post("/midnight-mango/billing/plan", { site: siteId, plan: "standard", confirm: "1" })).headers.location).toBe("/midnight-mango/billing?plan=1#sites");
  });

  it("changes a Site's Plan from cards showing what starts, what stops and the bill after (#261)", async () => {
    const billing = (await send(adminHost, "/midnight-mango/billing", { cookie })).body;
    expect(billing).toContain('aria-label="Plans"');
    const siteId = /\/billing\/sites\/([^/"]+)\/plan"/.exec(billing)![1];
    const screen = `/midnight-mango/billing/sites/${siteId}/plan`;
    const cards = await send(adminHost, screen, { cookie });
    expect(cards.status).toBe(200);
    expect(cards.body).toContain("See what changes");
    expect(cards.body).not.toContain("After the change");

    const toPro = (await send(adminHost, `${screen}?plan=pro`, { cookie })).body;
    expect(toPro).toContain("What starts");
    expect(toPro).toContain("30 AI site creator steps a month");
    expect(toPro).toContain("After the change");
    expect((await post("/midnight-mango/billing/plan", { site: siteId, plan: "pro", confirm: "1" })).headers.location).toBe("/midnight-mango/billing?plan=1#sites");

    const back = (await send(adminHost, `${screen}?plan=standard`, { cookie })).body;
    expect(back).toContain("What stops");
    expect(back).toContain("Keep Pro");
    expect((await post("/midnight-mango/billing/plan", { site: siteId, plan: "standard", confirm: "1" })).headers.location).toBe("/midnight-mango/billing?plan=1#sites");
    expect((await send(adminHost, "/midnight-mango/billing/sites/00000000-0000-0000-0000-000000000000/plan", { cookie })).status).toBe(404);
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
