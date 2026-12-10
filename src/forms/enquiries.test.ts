import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenSite, givenStaff } from "../../tests/fixtures";
import { artistRoles, artists, componentInstances, enquiries, enquiryAttempts, pages, workspaces } from "../db/schema";
import type { Email, Mailer } from "../email/mailer";
import { setLogSink } from "../observability/log";
import { eq } from "drizzle-orm";
import { answerName, parseEnquiryFields } from "./enquiry-fields";
import { deleteEnquiry, enquiryStartedToken, ENQUIRIES_PER_SENDER, findEnquiry, listEnquiries, submitEnquiry } from "./enquiries";

const db = useTestDb({ beforeEach, afterAll });

const settings = {
  heading: "Book us",
  intro: "",
  formName: "Booking enquiry",
  fields: "Your name | text | required\nDate of the gig | date | required\nType of event | choice: Wedding, Festival\nDetails | long text",
  sendTo: "bookings@band.test",
  submitLabel: "Send",
  thanks: "Thanks!",
};

const questions = parseEnquiryFields(settings.fields)!;
const shownAt = new Date("2026-12-10T12:00:00Z");
const later = (ms: number) => new Date(shownAt.getTime() + ms);

function recordingMailer(fail = false) {
  const sent: Email[] = [];
  const mailer: Mailer = {
    async send(email) {
      if (fail) throw new Error("mail service down");
      sent.push(email);
    },
  };
  return { mailer, sent };
}

function captureLogs() {
  const lines: string[] = [];
  setLogSink((line) => lines.push(line));
  return { events: () => lines.map((line) => JSON.parse(line)), text: () => lines.join("\n"), stop: () => setLogSink(null) };
}

async function given(props: Record<string, unknown> = settings) {
  const site = await givenSite(db, { subdomain: "undertones", name: "Undertones site", pages: [{ path: "/contact", title: "Contact", components: [{ type: "enquiry-form", props }] }] });
  const [component] = await db.select().from(componentInstances);
  const [artist] = await db.select().from(artists).where(eq(artists.id, site.artistId));
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, artist.workspaceId));
  return { site, componentId: component.id, artist, workspace };
}

function form(componentId: string, values: Record<string, string> = {}, startedAt = shownAt) {
  const data = new FormData();
  data.set("form", componentId);
  data.set("started", enquiryStartedToken(componentId, questions, startedAt));
  data.set("email", "fan@example.com");
  data.set(answerName(0), "Sam");
  data.set(answerName(1), "2027-06-01");
  data.set(answerName(2), "Wedding");
  data.set(answerName(3), "Somewhere nice");
  data.set("bc_leave_empty", "");
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

const submit = (site: { id: string; artistId: string }, mailer: Mailer, data: FormData, now = later(60_000), sender = "203.0.113.9") =>
  submitEnquiry(db, mailer, { site, form: data, sender, adminOrigin: "http://admin.bandcms.localhost:3000", now });

describe("the questions Designers write", () => {
  it("reads one question per line, with its type and whether it must be answered", () => {
    expect(parseEnquiryFields(settings.fields)).toEqual([
      { label: "Your name", type: "text", required: true, options: [] },
      { label: "Date of the gig", type: "date", required: true, options: [] },
      { label: "Type of event", type: "choice", required: false, options: ["Wedding", "Festival"] },
      { label: "Details", type: "long text", required: false, options: [] },
    ]);
    expect(parseEnquiryFields("Phone number")).toEqual([{ label: "Phone number", type: "text", required: false, options: [] }]);
  });

  it("refuses lines it can't read, so the settings form says so", () => {
    expect(parseEnquiryFields("Name | colour")).toBeNull();
    expect(parseEnquiryFields("Name | text | maybe")).toBeNull();
    expect(parseEnquiryFields("Kind | choice: Only one")).toBeNull();
    expect(parseEnquiryFields(Array.from({ length: 16 }, (_, i) => `Q${i}`).join("\n"))).toBeNull();
  });
});

describe("sending an enquiry", () => {
  it("keeps it and emails it to the form's address, with replies going to the visitor", async () => {
    const { site, componentId, artist, workspace } = await given();
    const { mailer, sent } = recordingMailer();
    const logs = captureLogs();
    try {
      expect(await submit(site, mailer, form(componentId))).toEqual({ outcome: "sent", componentId });
    } finally {
      logs.stop();
    }
    const [kept] = await db.select().from(enquiries);
    expect(kept).toMatchObject({
      artistId: artist.id,
      siteId: site.id,
      formName: "Booking enquiry",
      sentTo: "bookings@band.test",
      replyTo: "fan@example.com",
      emailStatus: "sent",
      answers: [
        { label: "Your name", value: "Sam" },
        { label: "Date of the gig", value: "2027-06-01" },
        { label: "Type of event", value: "Wedding" },
        { label: "Details", value: "Somewhere nice" },
      ],
    });
    expect(sent).toEqual([
      {
        kind: "enquiry",
        to: "bookings@band.test",
        replyTo: "fan@example.com",
        artistName: "Test Artist",
        siteName: "Undertones site",
        formName: "Booking enquiry",
        answers: kept.answers,
        link: `http://admin.bandcms.localhost:3000/${workspace.slug}/artists/${artist.id}/enquiries/${kept.id}`,
      },
    ]);
    expect(logs.events().find((e) => e.event === "enquiry.received")).toMatchObject({ enquiryId: kept.id, delivery: "sent", answers: 4 });
    // Never what the visitor wrote, their address or where they sent from.
    expect(logs.text()).not.toMatch(/fan@example\.com|Sam|Somewhere nice|203\.0\.113\.9/);
  });

  it("still keeps it when the email can't be sent, and says so", async () => {
    const { site, componentId } = await given();
    const logs = captureLogs();
    try {
      expect((await submit(site, recordingMailer(true).mailer, form(componentId))).outcome).toBe("sent");
    } finally {
      logs.stop();
    }
    const [kept] = await db.select().from(enquiries);
    expect(kept.emailStatus).toBe("failed");
    expect(logs.events().some((e) => e.event === "enquiry.email_failed")).toBe(true);
  });

  it("takes where to send it from the live form, never from what was posted", async () => {
    const { site, componentId } = await given();
    const { mailer, sent } = recordingMailer();
    await submit(site, mailer, form(componentId, { sendTo: "attacker@evil.test", to: "attacker@evil.test" }));
    expect(sent.map((email) => email.to)).toEqual(["bookings@band.test"]);
  });

  it("refuses missing or wrong answers, without keeping or sending anything", async () => {
    const { site, componentId } = await given();
    const { mailer, sent } = recordingMailer();
    expect((await submit(site, mailer, form(componentId, { [answerName(0)]: "" }))).outcome).toBe("invalid");
    expect((await submit(site, mailer, form(componentId, { email: "not an address" }))).outcome).toBe("invalid");
    expect((await submit(site, mailer, form(componentId, { [answerName(1)]: "next June" }))).outcome).toBe("invalid");
    expect((await submit(site, mailer, form(componentId, { [answerName(2)]: "Funeral" }))).outcome).toBe("invalid");
    expect(sent).toHaveLength(0);
    expect(await db.select().from(enquiries)).toHaveLength(0);
  });

  it("only takes enquiries for a live Enquiry form with an address, on this Site", async () => {
    const { site, componentId } = await given({ ...settings, sendTo: "" });
    const other = await givenSite(db, { subdomain: "other", pages: [{ path: "/", title: "Home", components: [{ type: "enquiry-form", props: settings }] }] });
    const [otherForm] = await db.select({ id: componentInstances.id }).from(componentInstances).innerJoin(pages, eq(pages.id, componentInstances.pageId)).where(eq(pages.siteId, other.id));
    const { mailer, sent } = recordingMailer();
    expect((await submit(site, mailer, form(componentId))).outcome).toBe("expired");
    expect((await submit(site, mailer, form(otherForm.id))).outcome).toBe("expired");
    await db.update(pages).set({ publishedAt: null }).where(eq(pages.siteId, other.id));
    expect((await submit(other, mailer, form(otherForm.id))).outcome).toBe("expired");
    expect(sent).toHaveLength(0);
  });
});

describe("spam protection", () => {
  it("quietly drops posts that fill the hidden box, come too fast, or carry no signed time", async () => {
    const { site, componentId } = await given();
    const { mailer, sent } = recordingMailer();
    const logs = captureLogs();
    try {
      expect(await submit(site, mailer, form(componentId, { bc_leave_empty: "http://spam.test" }))).toEqual({ outcome: "sent", componentId });
      expect((await submit(site, mailer, form(componentId), later(1000))).outcome).toBe("sent");
      expect((await submit(site, mailer, form(componentId, { started: "123.forged" }))).outcome).toBe("sent");
      const otherToken = enquiryStartedToken("11111111-1111-4111-8111-111111111111", questions, shownAt);
      expect((await submit(site, mailer, form(componentId, { started: otherToken }))).outcome).toBe("sent");
    } finally {
      logs.stop();
    }
    expect(sent).toHaveLength(0);
    expect(await db.select().from(enquiries)).toHaveLength(0);
    expect(logs.events().filter((e) => e.event === "enquiry.ignored").map((e) => e.reason)).toEqual(["honeypot", "too-fast", "token", "token"]);
  });

  it("asks for a form to be filled in again when its questions changed since it was shown", async () => {
    const { site, componentId } = await given();
    await db.update(componentInstances).set({ props: { ...settings, fields: "Details | long text\nYour name | text | required" } });
    const { mailer, sent } = recordingMailer();
    expect((await submit(site, mailer, form(componentId))).outcome).toBe("expired");
    expect(sent).toHaveLength(0);
  });

  it("asks for a form left open over a day to be filled in again", async () => {
    const { site, componentId } = await given();
    const { mailer, sent } = recordingMailer();
    expect((await submit(site, mailer, form(componentId), later(25 * 60 * 60 * 1000))).outcome).toBe("expired");
    expect(sent).toHaveLength(0);
  });

  it(`caps one sender at ${ENQUIRIES_PER_SENDER} enquiries to a Site in ten minutes, keeping only a keyed hash of where they sent from`, async () => {
    const { site, componentId } = await given();
    const { mailer, sent } = recordingMailer();
    for (let i = 0; i < ENQUIRIES_PER_SENDER; i++) expect((await submit(site, mailer, form(componentId))).outcome).toBe("sent");
    expect((await submit(site, mailer, form(componentId))).outcome).toBe("limited");
    // Only enquiries that would be sent count: posts refused for a missing answer never lock anyone out.
    const fresh = await givenSite(db, { subdomain: "fresh", pages: [{ path: "/", title: "Home", components: [{ type: "enquiry-form", props: settings }] }] });
    const [freshForm] = await db.select({ id: componentInstances.id }).from(componentInstances).innerJoin(pages, eq(pages.id, componentInstances.pageId)).where(eq(pages.siteId, fresh.id));
    for (let i = 0; i < ENQUIRIES_PER_SENDER + 2; i++) expect((await submit(fresh, mailer, form(freshForm.id, { [answerName(0)]: "" }))).outcome).toBe("invalid");
    expect((await submit(fresh, mailer, form(freshForm.id))).outcome).toBe("sent");
    expect((await submit(site, mailer, form(componentId), later(60_000), "198.51.100.1")).outcome).toBe("sent");
    expect((await submit(site, mailer, form(componentId), later(11 * 60_000))).outcome).toBe("sent");
    expect(sent).toHaveLength(ENQUIRIES_PER_SENDER + 3);
    const attempts = await db.select().from(enquiryAttempts);
    expect(attempts.map((a) => a.senderHash).join()).not.toContain("203.0.113.9");
  });
});

describe("enquiries in the admin", () => {
  it("lets owners and Editors read and delete them, and nobody else", async () => {
    const { site, componentId, artist, workspace } = await given();
    await submit(site, recordingMailer().mailer, form(componentId));
    const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
    const editor = await givenStaff(db, { workspaceId: workspace.id, email: "editor@x.test" });
    const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
    await db.insert(artistRoles).values([
      { artistId: artist.id, staffId: editor.id, role: "editor" },
      { artistId: artist.id, staffId: designer.id, role: "designer" },
    ]);

    const listed = await listEnquiries(db, editor, artist.id);
    expect(listed.enquiries).toMatchObject([{ formName: "Booking enquiry", replyTo: "fan@example.com", siteName: "Undertones site", emailStatus: "sent" }]);
    const id = listed.enquiries[0].id;
    expect(await findEnquiry(db, owner, artist.id, id)).toMatchObject({ id, siteName: "Undertones site" });
    await expect(listEnquiries(db, designer, artist.id)).rejects.toMatchObject({ code: "not-permitted" });
    await expect(findEnquiry(db, designer, artist.id, id)).rejects.toMatchObject({ code: "not-permitted" });
    await expect(deleteEnquiry(db, designer, artist.id, id)).rejects.toMatchObject({ code: "not-permitted" });
    await expect(findEnquiry(db, owner, artist.id, "nope")).rejects.toMatchObject({ code: "enquiry-not-found" });

    await deleteEnquiry(db, editor, artist.id, id);
    expect(await db.select().from(enquiries)).toHaveLength(0);
    await expect(deleteEnquiry(db, editor, artist.id, id)).rejects.toMatchObject({ code: "enquiry-not-found" });
  });

  it("keeps each Artist's enquiries to that Artist", async () => {
    const { site, componentId } = await given();
    await submit(site, recordingMailer().mailer, form(componentId));
    const [kept] = await db.select().from(enquiries);
    const other = await givenSite(db, { subdomain: "other" });
    const [otherArtist] = await db.select().from(artists).where(eq(artists.id, other.artistId));
    const otherOwner = await givenStaff(db, { workspaceId: otherArtist.workspaceId, email: "o@x.test", isOwner: true });
    await expect(findEnquiry(db, otherOwner, other.artistId, kept.id)).rejects.toMatchObject({ code: "enquiry-not-found" });
    await expect(findEnquiry(db, otherOwner, site.artistId, kept.id)).rejects.toMatchObject({ code: "artist-not-found" });
  });
});
