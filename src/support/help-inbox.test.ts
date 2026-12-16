import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { useTestDb } from "../../tests/db";
import { givenSite, givenStaff } from "../../tests/fixtures";
import { artists, helpRequests, sites, workspaces } from "../db/schema";
import type { Email, HelpReplyEmail } from "../email/mailer";
import { listPlatformLog } from "../platform/platform-log";
import { addPlatformStaff } from "../platform/platform-staff";
import { sendHelpRequest } from "./help";
import {
  addWorkingDays,
  helpRequestDetail,
  listHelpRequests,
  newPartOf,
  ownHelpRequest,
  ownHelpRequests,
  receiveHelpEmail,
  replyAddress,
  replyAsCustomer,
  replyAsPlatform,
  setHelpStatusAs,
} from "./help-inbox";

const db = useTestDb({ beforeEach, afterAll });
const SUPPORT = "support@bandcms.test";
const ADMIN = "https://admin.bandcms.test";
const PLATFORM = "https://platform.bandcms.test";

function recordingMailer(fail = false) {
  const sent: Email[] = [];
  const send = async (email: Email) => {
    if (fail) throw new Error("down");
    sent.push(email);
  };
  return { sent, mailer: { send } };
}

/** A Workspace with an owner and a Designer, one Standard and one Pro Site. */
async function given() {
  const site = await givenSite(db, { subdomain: "undertones", name: "Main site" });
  const [artist] = await db.select().from(artists).where(eq(artists.id, site.artistId));
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, artist.workspaceId));
  const [pro] = await db.insert(sites).values({ artistId: artist.id, name: "Pro site", subdomain: "pro-site", plan: "pro" }).returning();
  const ownerRow = await givenStaff(db, { workspaceId: workspace.id, email: "owner@mm.test", name: "Olive Owner", isOwner: true });
  const designerRow = await givenStaff(db, { workspaceId: workspace.id, email: "dee@mm.test", name: "Dee Designer" });
  const asker = (row: typeof ownerRow) => ({ id: row.id, workspaceId: workspace.id, isOwner: row.isOwner, name: row.name, email: row.email });
  const ll = await addPlatformStaff(db, { email: "ll@bandcms.test", name: "LL", role: "support" }, { script: "test set-up" });
  return { workspace, site, pro, owner: asker(ownerRow), designer: asker(designerRow), ll };
}

async function ask(g: Awaited<ReturnType<typeof given>>, who: "owner" | "designer", message: string, siteId: string, now: Date) {
  await sendHelpRequest(db, recordingMailer().mailer, { workspace: g.workspace, staff: g[who], siteId: who === "designer" ? "" : siteId, page: "", message, adminOrigin: ADMIN, to: SUPPORT, now });
  const [row] = await db.select().from(helpRequests).where(eq(helpRequests.message, message));
  return row;
}

describe("reply due times", () => {
  it("counts working days, Monday to Friday", () => {
    expect(addWorkingDays(new Date("2026-12-14T10:00:00Z"), 1)).toEqual(new Date("2026-12-15T10:00:00Z")); // Mon → Tue
    expect(addWorkingDays(new Date("2026-12-18T10:00:00Z"), 1)).toEqual(new Date("2026-12-21T10:00:00Z")); // Fri → Mon
    expect(addWorkingDays(new Date("2026-12-17T10:00:00Z"), 3)).toEqual(new Date("2026-12-22T10:00:00Z")); // Thu → Tue
    expect(addWorkingDays(new Date("2026-12-19T15:00:00Z"), 1)).toEqual(new Date("2026-12-22T09:00:00Z")); // Sat → Monday 9:00, + 1
  });
});

describe("the Help requests inbox (#276)", () => {
  it("lists New first, Pro first within them, then who has waited longest, with when a reply is due", async () => {
    const g = await given();
    const older = await ask(g, "designer", "Old standard question", g.site.id, new Date("2026-12-14T09:00:00Z"));
    await ask(g, "owner", "Newer Pro question", g.pro.id, new Date("2026-12-15T09:00:00Z"));
    const answered = await ask(g, "owner", "Answered already", g.site.id, new Date("2026-12-13T09:00:00Z"));
    await replyAsPlatform(db, g.ll, { requestId: answered.id, body: "Done.", close: false }, { mailer: recordingMailer().mailer, adminOrigin: ADMIN, support: SUPPORT });
    const listed = await listHelpRequests(db, {}, { page: 1, size: 25 });
    expect(listed.items.map((i) => [i.message, i.status, i.replyDue?.toISOString() ?? null])).toEqual([
      ["Newer Pro question", "new", "2026-12-16T09:00:00.000Z"],
      ["Old standard question", "new", "2026-12-17T09:00:00.000Z"],
      ["Answered already", "waiting", null],
    ]);
    expect((await listHelpRequests(db, { status: "waiting" }, { page: 1, size: 25 })).items.map((i) => i.id)).toEqual([answered.id]);
    expect((await listHelpRequests(db, { priority: "standard", q: "dee@mm" }, { page: 1, size: 25 })).items.map((i) => i.id)).toEqual([older.id]);
  });

  it("emails Platform staff's reply with a tagged reply-to address, and the customer's email reply threads back as New", async () => {
    const g = await given();
    const request = await ask(g, "designer", "Gallery won't save\nIt spins forever.", g.site.id, new Date("2026-12-14T09:00:00Z"));
    const { mailer, sent } = recordingMailer();
    await replyAsPlatform(db, g.ll, { requestId: request.id, body: "Which gallery?", close: false }, { mailer, adminOrigin: ADMIN, support: SUPPORT, now: new Date("2026-12-14T12:00:00Z") });
    const reply = sent[0] as HelpReplyEmail;
    const [kept] = await db.select().from(helpRequests).where(eq(helpRequests.id, request.id));
    expect(kept).toMatchObject({ status: "waiting", awaitingSince: null });
    expect(reply).toMatchObject({ kind: "help-reply", to: "dee@mm.test", replyTo: `support+${kept.replyKey}@bandcms.test`, subject: "Re: Gallery won't save", fromName: "LL", body: "Which gallery?", link: `${ADMIN}/${g.workspace.slug}/help/requests/${request.id}` });

    const notices = recordingMailer();
    const options = { mailer: notices.mailer, platformOrigin: PLATFORM, support: SUPPORT, now: new Date("2026-12-15T12:00:00Z") };
    const text = "The summer one.\n\nOn Tue, 15 Dec 2026, LL wrote:\n> Which gallery?";
    expect(await receiveHelpEmail(db, { from: "Dee <DEE@mm.test>", to: [`Band CMS <${replyAddress(kept.replyKey!, SUPPORT)}>`], subject: reply.subject, text }, options)).toBe("attached");
    const detail = await helpRequestDetail(db, request.id);
    expect(detail!.request).toMatchObject({ status: "new", awaitingSince: new Date("2026-12-15T12:00:00Z") });
    expect(detail!.messages.map((m) => [m.fromCustomer, m.authorName, m.body])).toEqual([
      [false, "LL", "Which gallery?"],
      [true, "Dee Designer", "The summer one."],
    ]);
    expect(notices.sent).toEqual([expect.objectContaining({ kind: "help-customer-replied", to: SUPPORT, staffName: "Dee Designer", link: `${PLATFORM}/help-requests/${request.id}` })]);
  });

  it("refuses email replies from outside the Workspace, without a tag, or with nothing new", async () => {
    const g = await given();
    const request = await ask(g, "designer", "Help", g.site.id, new Date());
    await replyAsPlatform(db, g.ll, { requestId: request.id, body: "Hi", close: false }, { mailer: recordingMailer().mailer, adminOrigin: ADMIN, support: SUPPORT });
    const [kept] = await db.select().from(helpRequests).where(eq(helpRequests.id, request.id));
    const to = [replyAddress(kept.replyKey!, SUPPORT)];
    const options = { mailer: recordingMailer().mailer, platformOrigin: PLATFORM, support: SUPPORT };
    expect(await receiveHelpEmail(db, { from: "stranger@evil.test", to, subject: "", text: "hi" }, options)).toBe("sender-unknown");
    expect(await receiveHelpEmail(db, { from: "dee@mm.test", to: [SUPPORT], subject: "", text: "hi" }, options)).toBe("unknown");
    expect(await receiveHelpEmail(db, { from: "dee@mm.test", to, subject: "", text: " \n " }, options)).toBe("empty");
    // An owner may answer too.
    expect(await receiveHelpEmail(db, { from: "owner@mm.test", to, subject: "", text: "Owner here" }, options)).toBe("attached");
  });

  it("keeps the reply when the email can't be sent only if it was sent: otherwise nothing changes", async () => {
    const g = await given();
    const request = await ask(g, "designer", "Help", g.site.id, new Date());
    await expect(replyAsPlatform(db, g.ll, { requestId: request.id, body: "Hi", close: false }, { mailer: recordingMailer(true).mailer, adminOrigin: ADMIN, support: SUPPORT })).rejects.toThrow("down");
    expect((await helpRequestDetail(db, request.id))!).toMatchObject({ messages: [], request: { status: "new", replyKey: null } });
    await expect(replyAsPlatform(db, g.ll, { requestId: request.id, body: " ", close: false }, { mailer: recordingMailer().mailer, adminOrigin: ADMIN, support: SUPPORT })).rejects.toMatchObject({ code: "help-reply-missing", field: "body" });
    await expect(replyAsPlatform(db, g.ll, { requestId: "nope", body: "x", close: false }, { mailer: recordingMailer().mailer, adminOrigin: ADMIN, support: SUPPORT })).rejects.toMatchObject({ code: "help-request-not-found" });
  });

  it("closes with a reply, or by itself, and opens again as New", async () => {
    const g = await given();
    const request = await ask(g, "owner", "Help", g.site.id, new Date());
    await replyAsPlatform(db, g.ll, { requestId: request.id, body: "Fixed.", close: true }, { mailer: recordingMailer().mailer, adminOrigin: ADMIN, support: SUPPORT });
    expect((await helpRequestDetail(db, request.id))!.request.status).toBe("closed");
    const at = new Date("2026-12-16T10:00:00Z");
    await setHelpStatusAs(db, g.ll, { requestId: request.id, status: "new" }, at);
    expect((await helpRequestDetail(db, request.id))!.request).toMatchObject({ status: "new", awaitingSince: at });
    await setHelpStatusAs(db, g.ll, { requestId: request.id, status: "closed" });
    expect((await helpRequestDetail(db, request.id))!.request).toMatchObject({ status: "closed", awaitingSince: null });
    expect((await listPlatformLog(db, { workspaceId: g.workspace.id }, { page: 1, size: 5 })).items.map((e) => e.kind)).toEqual(["help_request.closed", "help_request.reopened"]);
  });
});

describe("Help requests under Get help", () => {
  it("shows Staff their own requests, and owners every one in the Workspace, and takes their replies", async () => {
    const g = await given();
    const mine = await ask(g, "designer", "Designer's question", g.site.id, new Date("2026-12-14T09:00:00Z"));
    await ask(g, "owner", "Owner's question", g.site.id, new Date("2026-12-15T09:00:00Z"));
    expect((await ownHelpRequests(db, g.designer)).map((r) => r.message)).toEqual(["Designer's question"]);
    expect((await ownHelpRequests(db, g.owner)).map((r) => r.message)).toEqual(["Owner's question", "Designer's question"]);
    const owners = (await ownHelpRequests(db, g.owner))[0];
    expect(await ownHelpRequest(db, g.designer, owners.id)).toBeNull();

    const options = { mailer: recordingMailer().mailer, platformOrigin: PLATFORM, support: SUPPORT };
    await replyAsCustomer(db, g.designer, { requestId: mine.id, body: "Any news?" }, options);
    expect((await ownHelpRequest(db, g.designer, mine.id))!.messages.map((m) => m.body)).toEqual(["Any news?"]);
    await expect(replyAsCustomer(db, g.designer, { requestId: owners.id, body: "Sneaky" }, options)).rejects.toMatchObject({ code: "help-request-not-found" });
    await expect(replyAsCustomer(db, g.designer, { requestId: mine.id, body: "" }, options)).rejects.toMatchObject({ code: "help-message-missing" });
    // Still waiting since it was first sent: answering again doesn't push the reply-due time back.
    expect((await helpRequestDetail(db, mine.id))!.request.awaitingSince).toEqual(new Date("2026-12-14T09:00:00Z"));
  });
});

describe("the new part of an email reply", () => {
  it("drops the quoted earlier message", () => {
    expect(newPartOf("Thanks!\r\n\r\nOn Mon, 14 Dec 2026 at 10:00, Band CMS <support@x> wrote:\r\n> Hi")).toBe("Thanks!");
    expect(newPartOf("Yes\n-----Original Message-----\nFrom: x")).toBe("Yes");
    expect(newPartOf("Line one\nLine two")).toBe("Line one\nLine two");
    expect(newPartOf("Thanks\n\nOn Mon, 14 Dec 2026 at 10:00, Band CMS\n<support@x> wrote:\n> Hi")).toBe("Thanks");
    expect(newPartOf("Sure\n________________________________\nFrom: Band CMS")).toBe("Sure");
    // The customer's own words stay, even ones that look like headers or quotes.
    expect(newPartOf("From: the venue, they said no.\n> as quoted by them\nand more")).toBe("From: the venue, they said no.\n> as quoted by them\nand more");
    expect(newPartOf("> only quoted")).toBe("> only quoted");
  });
});
