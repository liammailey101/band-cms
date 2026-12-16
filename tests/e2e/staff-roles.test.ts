import { beforeAll, describe, expect, it } from "vitest";
import { send } from "./http";
import { adminHost, emailsTo, latestLinkFor, signInAs, signInWithLink } from "./outbox";

/** A Workspace owner invites Staff with per-Artist roles, against the real app on the seeded database. */
const ownerEmail = "owner@midnightmango.test";
const inviteeEmail = `editor-${Date.now().toString(36)}@example.com`;

let ownerCookie = "";

describe("inviting Staff with per-Artist roles", () => {
  beforeAll(async () => {
    ownerCookie = await signInAs("midnight-mango", ownerEmail);
  });

  it("invites an Editor of The Undertones who sees only that Artist and cannot manage the Workspace", async () => {
    const staffPage = await send(adminHost, "/midnight-mango/staff/new", { cookie: ownerCookie });
    expect(staffPage.status).toBe(200);
    const undertonesId = /for="role:([0-9a-f-]{36})"[^>]*>The Undertones</.exec(staffPage.body)?.[1];
    expect(undertonesId).toBeDefined();

    const invited = await send(adminHost, "/midnight-mango/staff/invite", {
      form: { email: inviteeEmail, name: "E2E Editor", [`role:${undertonesId}`]: "editor" },
      cookie: ownerCookie,
    });
    expect(invited.headers.location).toBe("/midnight-mango/staff?invited=1");
    const [invitation] = await emailsTo(inviteeEmail);
    expect(invitation.kind).toBe("invitation");

    const editorCookie = await signInWithLink("midnight-mango", await latestLinkFor(inviteeEmail));
    const home = await send(adminHost, "/midnight-mango", { cookie: editorCookie });
    // The Artists list on the page itself, not the sidebar's Artist switcher.
    const undertonesCard = home.body.split('id="main"')[1].split("<li").find((item) => item.includes(">The Undertones<"));
    expect(undertonesCard).toMatch(/data-slot="badge"[^>]*>Editor</);
    expect(home.body).not.toContain("Staff and roles");

    // Owner-only screens and actions are refused on the server, not just hidden.
    expect((await send(adminHost, "/midnight-mango/staff", { cookie: editorCookie })).status).toBe(404);
    expect((await send(adminHost, `/midnight-mango/artists/${undertonesId}`, { cookie: editorCookie })).status).toBe(404);
    const sneaky = await send(adminHost, "/midnight-mango/artists", {
      form: { name: "Sneaky" },
      cookie: editorCookie,
    });
    expect(sneaky.status).toBe(403);
    for (const path of ["/midnight-mango/staff/invite", `/midnight-mango/staff/${undertonesId}/roles`]) {
      const refused = await send(adminHost, path, { form: { email: "x@example.com" }, cookie: editorCookie });
      expect(refused.status).toBe(403);
    }

    // The owner removes them, which signs them out.
    const listed = await send(adminHost, "/midnight-mango/staff", { cookie: ownerCookie });
    const editorId = /\/midnight-mango\/staff\/([0-9a-f-]{36})"[^>]*>E2E Editor</.exec(listed.body)?.[1];
    const removed = await send(adminHost, `/midnight-mango/staff/${editorId}/remove`, {
      method: "POST",
      cookie: ownerCookie,
    });
    expect(removed.headers.location).toBe("/midnight-mango/staff");
    expect([303, 307]).toContain((await send(adminHost, "/midnight-mango", { cookie: editorCookie })).status);
  });
});
