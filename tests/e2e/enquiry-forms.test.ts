import { beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { adminHost, emailsTo, signInAs } from "./outbox";
import { adminOrigin, inBrowser } from "./browser";

/**
 * An Enquiry form against the real app: a Designer adds one to a Page, a
 * visitor sends it, it arrives by email (the outbox) and in the admin.
 */
const run = Date.now().toString(36);
const siteHost = `undertones.${platformDomain}`;
const origin = `http://${siteHost}`;
const sendTo = `bookings-${run}@band.test`;
let cookie = "";
let builder = "";
let componentId = "";
let settings: Record<string, string> = {};

const post = (path: string, form: Record<string, string> = {}) => send(adminHost, path, { method: "POST", form, cookie });
const hidden = (html: string, name: string) => new RegExp(`name="${name}" value="([^"]*)"`).exec(html)?.[1] ?? "";
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Each run sends from its own address, so reruns stay under the cap on enquiries per sender. */
const headers = { "x-forwarded-for": `e2e-${run}` };

describe("enquiry forms", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec(home.body)![1];
    builder = (await post(`${sitePath}/pages`, { title: `Bookings ${run}`, slug: `bookings-${run}` })).headers.location as string;
    const added = await post(`${builder}/components`, { type: "enquiry-form" });
    componentId = /#c-([0-9a-f-]{36})$/.exec(added.headers.location as string)![1];
    settings = {
      heading: "Book us",
      intro: "",
      formName: `Booking ${run}`,
      fields: "Your name | text | required\nType of event | choice: Wedding, Festival | required",
      sendTo,
      submitLabel: "Send enquiry",
      thanks: "Thanks, we'll be in touch.",
      choosePrompt: "Choose one",
      hints: "",
      privacyText: "We'll use what you send only to answer your enquiry. [Privacy notice](/privacy)",
    };
    const saved = await post(`${builder}/components/${componentId}`, settings);
    expect(saved.status).toBe(303);
    expect(saved.headers.location).not.toContain("error=");
    await post(`${builder}/publish`);
  });

  it("takes a visitor's enquiry, emails it to the form's address and keeps it for Staff", async () => {
    const page = await get(siteHost, `/bookings-${run}`);
    expect(page.status).toBe(200);
    expect(page.body).toContain(">Send enquiry</button>");
    expect(page.body).not.toContain(sendTo);
    const form = hidden(page.body, "form");
    const started = hidden(page.body, "started");
    // People take a few seconds to fill a form in.
    await sleep(3100);
    const sent = await send(siteHost, "/_enquiry", {
      form: { form, started, email: "fan@example.com", "answer-0": "Sam", "answer-1": "Wedding", bc_leave_empty: "", returnPath: `/bookings-${run}` },
      origin,
      headers,
    });
    expect(sent.headers.location).toBe(`/bookings-${run}?enquiry=sent&form=${form}`);
    expect((await get(siteHost, sent.headers.location as string)).body).toContain("Thanks, we&#x27;ll be in touch.");

    const [email] = await emailsTo(sendTo);
    expect(email).toMatchObject({ kind: "enquiry", replyTo: "fan@example.com", formName: `Booking ${run}`, answers: [{ label: "Your name", value: "Sam" }, { label: "Type of event", value: "Wedding" }] });
    const link = new URL(email.link);
    expect(link.host.split(":")[0]).toBe(adminHost);
    const screen = await send(adminHost, link.pathname, { cookie });
    expect(screen.status).toBe(200);
    expect(screen.body).toContain("fan@example.com");
    expect(screen.body).toContain("Wedding");
    const list = await send(adminHost, link.pathname.replace(/\/[0-9a-f-]{36}$/, ""), { cookie });
    expect(list.body).toContain(`Booking ${run}`);

    expect((await send(adminHost, `${link.pathname}/delete/confirm`, { method: "POST", cookie })).headers.location).toMatch(/\/enquiries\?deleted=1$/);
    expect((await send(adminHost, link.pathname, { cookie })).status).toBe(404);
  });

  it("turns away bots and other sites, and keeps an open form working after its Page is published again", async () => {
    const page = await get(siteHost, `/bookings-${run}`);
    const form = hidden(page.body, "form");
    const started = hidden(page.body, "started");
    const base = { form, started, email: "bot@example.com", "answer-0": "Bot", "answer-1": "Wedding", returnPath: `/bookings-${run}` };
    // Straight away, or with the hidden box filled: told it went, nothing sent.
    expect((await send(siteHost, "/_enquiry", { form: base, origin, headers })).headers.location).toBe(`/bookings-${run}?enquiry=sent&form=${form}`);
    expect((await send(siteHost, "/_enquiry", { form: { ...base, bc_leave_empty: "spam" }, origin, headers })).headers.location).toContain("enquiry=sent");
    expect((await send(siteHost, "/_enquiry", { form: base, origin: "https://evil.example" })).status).toBe(403);
    expect((await emailsTo(sendTo)).filter((e) => JSON.stringify(e).includes("bot@example.com"))).toHaveLength(0);

    // A form the visitor has open keeps working when its Page is changed and published again.
    await post(`${builder}/components/${componentId}`, { ...settings, heading: "Book us now" });
    await post(`${builder}/publish`);
    expect((await get(siteHost, `/bookings-${run}`)).body).toContain("Book us now");
    await sleep(3100);
    const later = await send(siteHost, "/_enquiry", { form: { ...base, email: "late@example.com" }, origin, headers });
    expect(later.headers.location).toBe(`/bookings-${run}?enquiry=sent&form=${form}`);
    expect(await emailsTo(sendTo)).toHaveLength(2);
  });

  it("edits the questions as rows, in order, naming the question at fault (#262)", async () => {
    await inBrowser(cookie, async (page) => {
      await page.goto(`${adminOrigin()}${builder}?component=${componentId}`);
      const second = page.getByRole("textbox", { name: "Label (question 2)" });
      await second.waitFor();
      expect(await second.inputValue()).toBe("Type of event");
      expect(await page.getByRole("textbox", { name: "Details (question 2)" }).inputValue()).toBe("Wedding, Festival");
      await page.getByRole("button", { name: "Add a question" }).click();
      await page.getByRole("textbox", { name: "Label (question 3)" }).fill("Venue");
      await page.getByRole("textbox", { name: "Asked only when (question 3)" }).fill("Type of event is Birthday");
      await page.getByRole("button", { name: "Save Enquiry form" }).click();
      await page.getByRole("alert").filter({ hasText: "Question 3: Venue: Asked only when must name an earlier choice question" }).waitFor();
      await page.getByRole("textbox", { name: "Asked only when (question 3)" }).fill("Type of event is Wedding");
      await page.getByRole("checkbox", { name: "Required (question 3)" }).check();
      await page.getByRole("button", { name: "Move up: Question 2: Type of event" }).click();
      await page.getByRole("button", { name: "Save Enquiry form" }).click();
      await page.waitForURL(/saved=1/);
    });
    // Browsers send a text box's lines with CRLF, as the plain box did.
    const screen = (await send(adminHost, `${builder}?component=${componentId}`, { cookie })).body.replace(/\r\n/g, "\n");
    expect(screen).toContain("Type of event | choice: Wedding, Festival | required\nYour name | text | required\nVenue | text | required | when Type of event is Wedding");
  });
});
