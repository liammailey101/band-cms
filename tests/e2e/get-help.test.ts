import { beforeAll, describe, expect, it } from "vitest";
import { send } from "./http";
import { adminHost, emailsTo, signInAs } from "./outbox";

/** Get help (#218): from any admin screen, a request emailed to support with where it came from. */
const support = process.env.SUPPORT_EMAIL ?? "support@bandcms.localhost";
let cookie = "";

describe("Get help", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
  });

  it("is linked from every admin screen, with the screen it came from", async () => {
    for (const path of ["/midnight-mango", "/midnight-mango/staff", "/midnight-mango/billing"]) {
      const page = await send(adminHost, path, { cookie });
      expect(page.body, path).toContain(`/midnight-mango/help?from=${encodeURIComponent(path)}`);
    }
    const help = await send(adminHost, `/midnight-mango/help?from=${encodeURIComponent("/midnight-mango/staff")}`, { cookie });
    expect(help.status).toBe(200);
    expect(help.body).toContain("within 1 working day");
    expect(help.body).toContain("within 3 working days");
  });

  it("emails support, replying to the Staff member, and says when to expect a reply", async () => {
    const before = (await emailsTo(support)).length;
    const message = `Can't find the Theme screen ${Date.now()}`;
    const sent = await send(adminHost, "/midnight-mango/help/send", { method: "POST", form: { page: "/midnight-mango/staff", site: "", message }, cookie });
    expect(sent.status).toBe(303);
    expect(sent.headers.location).toContain("sent=standard");
    const emails = (await emailsTo(support)) as unknown as { kind: string; subject: string; replyTo: string; message: string; link: string }[];
    expect(emails.length).toBe(before + 1);
    expect(emails.at(-1)).toMatchObject({ kind: "help-request", replyTo: "owner@midnightmango.test", message });
    expect(emails.at(-1)!.subject).toMatch(/^Help: /);
    expect(emails.at(-1)!.link).toMatch(/\/midnight-mango\/staff$/);
  });

  it("refuses an empty request with a message on the form", async () => {
    const sent = await send(adminHost, "/midnight-mango/help/send", { method: "POST", form: { page: "/midnight-mango", site: "", message: " " }, cookie });
    expect(sent.headers.location).toContain("error=help-message-missing");
  });
});
