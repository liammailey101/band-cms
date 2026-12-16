import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { send } from "./http";
import { adminHost, latestLinkFor, signInAs, signInWithLink } from "./outbox";

/** An owner turns on Artist contributors; a band member's Gig goes live only after Staff approve it. */
const run = Date.now().toString(36);
const bandEmail = `band-${run}@example.com`;
let ownerCookie = "";
let artistPath = "";
let artistId = "";

const gig = (input: Record<string, string> = {}) => ({
  slug: "",
  date: "2099-06-01",
  time: "20:00",
  venue: "Limelight",
  city: "Belfast",
  country: "UK",
  status: "on-sale",
  ticketUrl: "https://tickets.example.com",
  supportActs: "",
  setList: "",
  galleryUrl: "",
  ...input,
});

describe("Artist contributors and Approval", () => {
  beforeAll(async () => {
    ownerCookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    artistPath = (await send(adminHost, "/midnight-mango/artists", { form: { name: `Approval check ${run}` }, cookie: ownerCookie })).headers.location as string;
    artistId = artistPath.split("/").pop()!;
    await send(adminHost, `${artistPath}/sites`, { form: { name: `approve-${run}`, subdomain: `approve-${run}` }, cookie: ownerCookie });
  });

  afterAll(async () => {
    if (artistPath) await send(adminHost, `${artistPath}/remove/confirm`, { method: "POST", cookie: ownerCookie });
    const listed = await send(adminHost, "/midnight-mango/staff", { cookie: ownerCookie });
    const bandId = new RegExp(`/midnight-mango/staff/([0-9a-f-]{36})"[^>]*>Band member ${run}<`).exec(listed.body)?.[1];
    if (bandId) await send(adminHost, `/midnight-mango/staff/${bandId}/remove`, { method: "POST", cookie: ownerCookie });
  });

  it("refuses the role until contributors are on, then queues the contributor's Gig until an owner approves it", async () => {
    const invite = (role: string) =>
      send(adminHost, "/midnight-mango/staff/invite", { form: { email: bandEmail, name: `Band member ${run}`, [`role:${artistId}`]: role }, cookie: ownerCookie });
    expect((await invite("contributor")).headers.location).toBe("/midnight-mango/staff/new?error=contributors-off");

    const settings = await send(adminHost, `${artistPath}/contributors`, { form: { enabled: "on", approval: "on" }, cookie: ownerCookie });
    expect(settings.headers.location).toBe(`${artistPath}?contributors=saved`);
    expect((await invite("contributor")).headers.location).toBe("/midnight-mango/staff?invited=1");
    const bandCookie = await signInWithLink("midnight-mango", await latestLinkFor(bandEmail));

    // Content only: no Pages, Theme, profile or Approvals for them.
    const home = await send(adminHost, "/midnight-mango", { cookie: bandCookie });
    expect(home.body).toMatch(/data-slot="badge"[^>]*>Artist contributor</);
    expect(home.body).toContain(`${artistPath}/gigs`);
    expect(home.body).not.toContain(`${artistPath}/profile`);
    expect(home.body).not.toContain('href="/midnight-mango/approvals"');
    expect((await send(adminHost, `${artistPath}/profile`, { cookie: bandCookie })).status).toBe(404);

    const created = await send(adminHost, `${artistPath}/gigs/create`, { form: gig(), cookie: bandCookie });
    const item = (created.headers.location as string).split("?")[0];
    const screen = await send(adminHost, item, { cookie: bandCookie });
    expect(screen.body).toContain("Save and submit for approval");
    expect(screen.body).not.toContain("Save and publish");
    expect((await send(adminHost, `${item}/publish`, { form: gig(), cookie: bandCookie })).headers.location).toBe(`${item}?error=not-permitted`);

    expect((await send(adminHost, `${item}/submit`, { form: gig(), cookie: bandCookie })).headers.location).toBe(`${item}?submitted=1`);
    const waiting = await send(adminHost, item, { cookie: bandCookie });
    expect(waiting.body).toContain("Waiting for Approval");
    // Autosave would withdraw it, so the save bar (#127) leaves saving to Save draft while it waits.
    expect(waiting.body).toContain("Changes aren&#x27;t saved by themselves while this waits for Approval");

    // The owner sends it back with a note, then approves the resubmitted Draft.
    const queue = await send(adminHost, "/midnight-mango/approvals", { cookie: ownerCookie });
    const approvalId = new RegExp(`id="approval-([0-9a-f-]{36})"[\\s\\S]*?Limelight, Belfast`).exec(queue.body)?.[1];
    expect(approvalId).toBeDefined();
    const sentBack = await send(adminHost, `/midnight-mango/approvals/${approvalId}/send-back`, { form: { note: "Add the time." }, cookie: ownerCookie });
    expect(sentBack.headers.location).toBe("/midnight-mango/approvals?sentBack=1");
    expect((await send(adminHost, item, { cookie: bandCookie })).body).toContain("Add the time.");

    await send(adminHost, `${item}/submit`, { form: gig({ time: "19:30" }), cookie: bandCookie });
    const approved = await send(adminHost, `/midnight-mango/approvals/${approvalId}/approve`, { method: "POST", cookie: ownerCookie });
    expect(approved.headers.location).toBe("/midnight-mango/approvals?approved=1");
    const after = await send(adminHost, item, { cookie: bandCookie });
    expect(after.body).not.toContain("Waiting for Approval");
    expect(after.body).toMatch(/data-slot="badge"[^>]*>Published</);
  });
});
