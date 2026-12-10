import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { parseEnquiryFields, type EnquiryFormSettings } from "../forms/enquiry-fields";
import type { ComponentContext } from "./definition";
import { EnquiryForm, enquiryFormComponent } from "./enquiry-form";

const props: EnquiryFormSettings = {
  ...(enquiryFormComponent.defaults as EnquiryFormSettings),
  sendTo: "bookings@band.test",
  fields: "Your name | text | required\nPhone | phone\nWhen | date | required\nKind | choice: Wedding, Festival\nMessage | long text | required",
};
const componentId = "11111111-1111-4111-8111-111111111111";
const data = { questions: parseEnquiryFields(props.fields)!, componentId, started: "signed", outcome: null, returnPath: "/contact" };

describe("Enquiry form Component", () => {
  it("shows nothing until it has an address to send to", () => {
    expect(renderToStaticMarkup(<EnquiryForm {...props} sendTo="" data={data} />)).toBe("");
  });

  it("asks for the visitor's email first, then each question with a label, the right kind of box, and checks the browser can make", () => {
    const html = renderToStaticMarkup(<EnquiryForm {...props} data={data} />);
    expect(html).toContain('action="/_enquiry"');
    const tag = (name: string) => html.match(new RegExp(`<(input|select|textarea)[^>]*name="${name}"[^>]*>`))?.[0] ?? "";
    const labelFor = (name: string) => html.match(new RegExp(`<label for="${tag(name).match(/id="([^"]+)"/)?.[1]}"[^>]*>(.*?)</label>`))?.[1];
    expect(html.indexOf('name="email"')).toBeLessThan(html.indexOf('name="answer-0"'));
    expect(labelFor("email")).toBe("Your email address");
    expect(tag("email")).toMatch(/type="email"/);
    expect(tag("email")).toMatch(/required=""/);
    expect(labelFor("answer-0")).toBe("Your name");
    expect(tag("answer-0")).toMatch(/^(?=.*type="text")(?=.*required="")(?=.*maxLength="200")/);
    expect(labelFor("answer-1")).toBe('Phone<span class="c-enquiry-form__optional"> (optional)</span>');
    expect(tag("answer-1")).toMatch(/type="tel"/);
    expect(tag("answer-1")).not.toMatch(/required/);
    expect(tag("answer-2")).toMatch(/^(?=.*type="date")(?=.*required="")/);
    expect(tag("answer-3")).toMatch(/^<select/);
    expect(html).toContain('<option value="" selected="">Choose one</option><option value="Wedding">Wedding</option>');
    expect(tag("answer-4")).toMatch(/^<textarea(?=.*required="")(?=.*maxLength="5000")/);
    expect(html.match(/<input[^>]*name="bc_leave_empty"[^>]*>/)?.[0]).toMatch(/tabindex="-1"/i);
    expect(html).toContain(`name="form" value="${componentId}"`);
    expect(html).toContain('name="started" value="signed"');
    expect(html).toContain('name="returnPath" value="/contact"');
    expect(html).toContain('href="/privacy"');
    expect(html).toContain(">Send</button>");
    expect(html).not.toContain("bookings@band.test");
  });

  it("thanks the visitor in place of the form once sent, and says kindly when it wasn't", () => {
    const sent = renderToStaticMarkup(<EnquiryForm {...props} data={{ ...data, outcome: "sent" }} />);
    expect(sent).toContain("Thanks, your enquiry has been sent.");
    expect(sent).not.toContain("<form");
    const expired = renderToStaticMarkup(<EnquiryForm {...props} data={{ ...data, outcome: "expired" }} />);
    expect(expired).toContain("c-enquiry-form__notice c-enquiry-form__notice--problem");
    expect(expired).toContain("<form");
  });

  it("in a preview, shows the form without its button", () => {
    const html = renderToStaticMarkup(<EnquiryForm {...props} data={{ ...data, componentId: null, started: "" }} />);
    expect(html).toContain("can be sent once the Page is published");
    expect(html).not.toContain("<button");
    expect(html).not.toContain('name="form"');
  });

  const context = (query: string, extra: Partial<ComponentContext> = {}) =>
    ({ basePath: "/contact", pageNumber: 1, query: new URLSearchParams(query), now: new Date(), componentId, ...extra }) as unknown as ComponentContext;

  it("shows an answer only on the form it came from, and comes back without it", async () => {
    const mine = await enquiryFormComponent.load!(props, context(`enquiry=sent&form=${componentId}&x=1`));
    expect(mine).toMatchObject({ outcome: "sent", returnPath: "/contact?x=1", componentId });
    expect((mine as { started: string }).started).toMatch(new RegExp(`^${componentId}:[\\w-]{16}:\\d+\\.`));
    expect(await enquiryFormComponent.load!(props, context("enquiry=sent&form=22222222-2222-4222-8222-222222222222"))).toMatchObject({ outcome: null });
    expect(await enquiryFormComponent.load!(props, context("enquiry=expired&form=22222222-2222-4222-8222-222222222222"))).toMatchObject({ outcome: "expired" });
    expect(await enquiryFormComponent.load!(props, context("", { isPreview: true }))).toMatchObject({ componentId: null, started: "" });
  });

  it("refuses settings with questions it can't read or an address that isn't one", () => {
    expect(enquiryFormComponent.schema.safeParse({ ...props, fields: "Name | colour" }).success).toBe(false);
    expect(enquiryFormComponent.schema.safeParse({ ...props, sendTo: "bookings" }).success).toBe(false);
    expect(enquiryFormComponent.schema.safeParse(enquiryFormComponent.defaults).success).toBe(true);
  });
});
