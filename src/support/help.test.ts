import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";
import { useTestDb } from "../../tests/db";
import { givenSite, givenStaff } from "../../tests/fixtures";
import { artists, helpRequests, workspaces } from "../db/schema";
import type { Email, HelpRequestEmail, Mailer } from "../email/mailer";
import { WorkspaceError } from "../admin/workspace-error";
import { HELP_REQUESTS_PER_HOUR, hasPrioritySupport, ownAdminPath, replyPromise, sendHelpRequest, supportAddress } from "./help";

const db = useTestDb({ beforeEach, afterAll });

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

async function given() {
  const site = await givenSite(db, { subdomain: "undertones", name: "Main site" });
  const [artist] = await db.select().from(artists).where(eq(artists.id, site.artistId));
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.id, artist.workspaceId));
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@mm.test", name: "Olive Owner", isOwner: true });
  return { site, workspace, staff: { id: owner.id, workspaceId: workspace.id, isOwner: true, name: "Olive Owner", email: "owner@mm.test" } };
}

const base = (g: Awaited<ReturnType<typeof given>>, extra: Partial<Parameters<typeof sendHelpRequest>[2]> = {}) => ({
  workspace: g.workspace,
  staff: g.staff,
  siteId: g.site.id,
  page: `/${g.workspace.slug}/sites/${g.site.id}/theme`,
  message: "The Theme won't publish.",
  adminOrigin: "https://admin.bandcms.test",
  to: "support@bandcms.test",
  ...extra,
});

describe("Get help", () => {
  it("emails support with the Workspace, Site, page and Plan, replying to the Staff member, and keeps the request", async () => {
    const g = await given();
    const { mailer, sent } = recordingMailer();
    expect(await sendHelpRequest(db, mailer, base(g))).toEqual({ priority: false, days: 3 });
    const email = sent[0] as HelpRequestEmail;
    expect(email).toMatchObject({
      kind: "help-request",
      to: "support@bandcms.test",
      replyTo: "owner@mm.test",
      staffName: "Olive Owner",
      workspaceName: g.workspace.name,
      siteName: "Test Artist: Main site",
      plan: "standard",
      message: "The Theme won't publish.",
      link: `https://admin.bandcms.test/${g.workspace.slug}/sites/${g.site.id}/theme`,
    });
    const [kept] = await db.select().from(helpRequests);
    expect(email.inboxLink).toBe(`https://platform.bandcms.test/help-requests/${kept.id}`);
    expect(email.subject).toBe(`Help: ${g.workspace.name} (Test Artist: Main site)`);
    const [row] = await db.select().from(helpRequests);
    expect(row).toMatchObject({ staffId: g.staff.id, siteId: g.site.id, plan: "standard", priority: false, emailStatus: "sent" });
  });

  it("can be about no one Site, and never links outside the Workspace's admin", async () => {
    const g = await given();
    const { mailer, sent } = recordingMailer();
    await sendHelpRequest(db, mailer, base(g, { siteId: "", page: "https://evil.test/x" }));
    expect(sent[0]).toMatchObject({ siteName: "No one Site", plan: "None", link: `https://admin.bandcms.test/${g.workspace.slug}` });
  });

  it("links only to this Workspace's own admin paths", () => {
    expect(ownAdminPath("mm", "/mm")).toBe("/mm");
    expect(ownAdminPath("mm", "/mm/staff?x=1")).toBe("/mm/staff?x=1");
    expect(ownAdminPath("mm", "/mm-other/staff")).toBe("");
    expect(ownAdminPath("mm", "//evil.test/mm")).toBe("");
  });

  it("refuses an empty or overlong message and a Site the Staff member can't see", async () => {
    const g = await given();
    const { mailer } = recordingMailer();
    await expect(sendHelpRequest(db, mailer, base(g, { message: "  " }))).rejects.toMatchObject({ code: "help-message-missing" });
    await expect(sendHelpRequest(db, mailer, base(g, { message: "x".repeat(5001) }))).rejects.toMatchObject({ code: "help-message-too-long" });
    const other = await givenSite(db, { subdomain: "elsewhere" });
    await expect(sendHelpRequest(db, mailer, base(g, { siteId: other.id }))).rejects.toMatchObject({ code: "help-site-unknown" });
    expect(await db.select().from(helpRequests)).toEqual([]);
  });

  it("limits each Staff member to a few requests an hour", async () => {
    const g = await given();
    const { mailer } = recordingMailer();
    const now = new Date("2026-12-14T10:00:00Z");
    for (let i = 0; i < HELP_REQUESTS_PER_HOUR; i++) await sendHelpRequest(db, mailer, base(g, { now }));
    await expect(sendHelpRequest(db, mailer, base(g, { now }))).rejects.toMatchObject({ code: "help-too-many" });
    await expect(sendHelpRequest(db, mailer, base(g, { now: new Date("2026-12-14T11:00:01Z") }))).resolves.toBeTruthy();
  });

  it("keeps a request whose email failed, and says so", async () => {
    const g = await given();
    const { mailer } = recordingMailer(true);
    const refused = await sendHelpRequest(db, mailer, base(g)).catch((e: unknown) => e);
    expect(refused).toBeInstanceOf(WorkspaceError);
    expect(refused).toMatchObject({ code: "help-not-sent" });
    expect((await db.select().from(helpRequests))[0].emailStatus).toBe("failed");
  });

  it("gives Pro Sites priority: PRIORITY subject, reply within 1 working day", () => {
    expect(hasPrioritySupport("pro")).toBe(true);
    expect(hasPrioritySupport("plus")).toBe(false);
    expect(hasPrioritySupport(null)).toBe(false);
    expect(replyPromise(true)).toBe("within 1 working day");
    expect(replyPromise(false)).toBe("within 3 working days");
  });

  it("sends to SUPPORT_EMAIL, and refuses to guess in production", () => {
    expect(supportAddress({ SUPPORT_EMAIL: "help@bandcms.com" })).toBe("help@bandcms.com");
    expect(supportAddress({})).toBe("support@bandcms.localhost");
    expect(() => supportAddress({ NODE_ENV: "production" })).toThrow(/SUPPORT_EMAIL/);
  });
});
