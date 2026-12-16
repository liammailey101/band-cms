import AxeBuilder from "@axe-core/playwright";
import { chromium, type Browser, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { getDb } from "@/db/client";
import { eq } from "drizzle-orm";
import { artists, helpRequests, sites, workspaces } from "@/db/schema";
import { recordPlatformChange } from "@/platform/platform-log";
import { addPlatformStaff } from "@/platform/platform-staff";
import { givenWorkspace } from "../fixtures";
import { totpCode, totpStep } from "@/platform/totp";
import { baseUrl, platformDomain, send, type HttpResponse } from "./http";
import { adminHost, emailsTo, latestLinkFor, signInAs, signInWithLink } from "./outbox";

/**
 * The Platform admin (#267, ADR 0012) at platform.<PLATFORM_DOMAIN>: emailed
 * link plus a second step, its own sessions, and its shell's accessibility.
 */
const TEST_ACTOR = { script: "end-to-end test set-up" };
const platformHost = `platform.${platformDomain}`;
const port = baseUrl.port ? `:${baseUrl.port}` : "";
const platform = (path: string) => `${baseUrl.protocol}//${platformHost}${port}${path}`;
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const run = Date.now().toString(36);

function platformCookie(res: HttpResponse) {
  const pair = [res.headers["set-cookie"] ?? []].flat().find((c) => c.startsWith("bandcms_platform_session="));
  return pair?.split(";")[0] ?? "";
}

/** Use the newest emailed link for `email`: the half-finished session's cookie. */
async function useLink(email: string) {
  const token = (await latestLinkFor(email)).searchParams.get("token")!;
  const confirm = await send(platformHost, "/sign-in/confirm", { form: { token } });
  expect(confirm.status).toBe(303);
  expect(confirm.headers.location).toBe("/sign-in/second-step");
  return platformCookie(confirm);
}

/** Sign in for the first time over HTTP, setting up an authenticator app. Returns the signed-in cookie and the app's secret. */
async function firstSignIn(email: string) {
  await send(platformHost, "/sign-in/send", { form: { email } });
  const half = await useLink(email);
  const setUp = await send(platformHost, "/sign-in/second-step", { cookie: half });
  const secret = /data-totp-secret="([A-Z2-7]+)"/.exec(setUp.body)![1];
  const done = await send(platformHost, "/sign-in/set-up-code", { form: { code: totpCode(secret, totpStep(new Date())) }, cookie: half });
  expect(done.status).toBe(303);
  expect(done.headers.location).toBe("/");
  return { cookie: platformCookie(done), secret };
}

describe("Platform admin sign-in", () => {
  const ownerEmail = `owner-${run}@bandcms.test`;
  const supportEmail = `support-${run}@bandcms.test`;
  let ownerCookie = "";
  let pilot = { id: "", cookie: "" };

  beforeAll(async () => {
    await addPlatformStaff(getDb(), { email: ownerEmail, name: "Platform Owner", role: "owner" }, TEST_ACTOR);
  });

  it("needs the emailed link and then a second step", async () => {
    expect((await send(platformHost, "/")).headers.location).toBe("/sign-in");
    await send(platformHost, "/sign-in/send", { form: { email: ownerEmail } });
    expect((await emailsTo(ownerEmail)).at(-1)).toMatchObject({ kind: "platform-sign-in" });
    const half = await useLink(ownerEmail);
    // The link alone opens nothing.
    expect((await send(platformHost, "/", { cookie: half })).headers.location).toBe("/sign-in/second-step");
    expect((await send(platformHost, "/staff/add", { form: { name: "X", email: `x-${run}@bandcms.test`, role: "owner" }, cookie: half })).headers.location).toBe("/sign-in");

    const setUp = await send(platformHost, "/sign-in/second-step", { cookie: half });
    const secret = /data-totp-secret="([A-Z2-7]+)"/.exec(setUp.body)![1];
    const wrong = await send(platformHost, "/sign-in/set-up-code", { form: { code: "000000" }, cookie: half });
    expect(wrong.headers.location).toBe("/sign-in/second-step?error=code-wrong");
    const done = await send(platformHost, "/sign-in/set-up-code", { form: { code: totpCode(secret, totpStep(new Date())) }, cookie: half });
    ownerCookie = platformCookie(done);
    expect(ownerCookie).not.toBe(half);
    expect([done.headers["set-cookie"] ?? []].flat()[0]).toMatch(/HttpOnly/i);

    const home = await send(platformHost, "/", { cookie: ownerCookie });
    expect(home.status).toBe(200);
    expect(home.body).toContain("Platform staff");
    // The half-finished session's token was replaced, not promoted.
    expect((await send(platformHost, "/", { cookie: half })).headers.location).toBe("/sign-in");
  });

  it("asks for an authenticator code the next time", async () => {
    await send(platformHost, "/sign-in/send", { form: { email: ownerEmail } });
    const half = await useLink(ownerEmail);
    const page = await send(platformHost, "/sign-in/second-step", { cookie: half });
    expect(page.body).toContain("Confirm it");
    expect(page.body).not.toContain("data-totp-secret");
    // Someone with only the link can't set up a new way in.
    expect((await send(platformHost, "/sign-in/set-up-code", { form: { code: "123456" }, cookie: half })).headers.location).toBe("/sign-in?error=sign-in-ended");
  });

  it("keeps Workspace Staff sessions and Platform sessions apart", async () => {
    const staffCookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    expect((await send(platformHost, "/", { cookie: staffCookie })).headers.location).toBe("/sign-in");
    expect((await send(platformHost, "/staff", { cookie: staffCookie })).headers.location).toBe("/sign-in");
    expect((await send(adminHost, "/midnight-mango", { cookie: ownerCookie })).headers.location).toBe("/midnight-mango/sign-in");
    // The Workspace admin's sign-in address doesn't know Platform staff.
    await send(adminHost, "/midnight-mango/sign-in/send", { form: { email: ownerEmail } });
    expect((await emailsTo(ownerEmail)).filter((e) => e.kind !== "platform-sign-in")).toEqual([]);
  });

  it("lets a Platform owner add Platform support, who can't manage staff", async () => {
    const added = await send(platformHost, "/staff/add", { form: { name: "Support Person", email: supportEmail, role: "support" }, cookie: ownerCookie });
    expect(added.headers.location).toBe("/staff?added=1");
    expect((await emailsTo(supportEmail)).at(-1)).toMatchObject({ kind: "platform-sign-in" });

    const refused = await send(platformHost, "/staff/add", { form: { name: "Again", email: supportEmail, role: "support" }, cookie: ownerCookie });
    expect(refused.headers.location).toBe("/staff/new?error=email-taken&field=email");
    expect((await send(platformHost, "/staff/add", { form: { name: "X", email: `x-${run}@bandcms.test`, role: "owner" }, cookie: ownerCookie, origin: "https://evil.example" })).status).toBe(403);

    const { cookie: supportCookie } = await firstSignIn(supportEmail);
    expect((await send(platformHost, "/", { cookie: supportCookie })).body).not.toContain('href="/staff"');
    expect((await send(platformHost, "/staff", { cookie: supportCookie })).status).toBe(404);
    expect((await send(platformHost, "/staff/add", { form: { name: "X", email: `x-${run}@bandcms.test`, role: "owner" }, cookie: supportCookie })).status).toBe(403);
    const [mango] = await getDb().select().from(workspaces).where(eq(workspaces.slug, "midnight-mango"));
    const [undertones] = await getDb().select().from(sites).where(eq(sites.subdomain, "undertones"));
    expect((await send(platformHost, `/workspaces/${mango.id}/sites/${undertones.id}`, { cookie: supportCookie })).status).toBe(404);
    expect((await send(platformHost, "/ai-spend", { cookie: supportCookie })).status).toBe(404);
    expect((await send(platformHost, "/business", { cookie: supportCookie })).status).toBe(404);
    expect((await send(platformHost, `/workspaces/${mango.id}/sites/${undertones.id}/billing`, { form: { plan: "pro", freeUntil: "", reason: "x" }, cookie: supportCookie })).status).toBe(403);
    expect((await send(platformHost, `/workspaces/${mango.id}/free-builds`, { form: { count: "2", reason: "x" }, cookie: supportCookie })).status).toBe(403);
    expect((await send(platformHost, `/workspaces/${mango.id}`, { cookie: supportCookie })).body).not.toContain("Give free builds");
  });

  it("logs every change in the Platform log, and shows a Workspace's owners theirs", async () => {
    const log = await send(platformHost, "/log?kind=staff.added", { cookie: ownerCookie });
    expect(log.body).toContain("Added Support Person (" + supportEmail + ") as Platform support");

    const [mango] = await getDb().select().from(workspaces).where(eq(workspaces.slug, "midnight-mango"));
    const words = `Band CMS checked your Workspace ${run}`;
    await recordPlatformChange(getDb(), { actor: { script: "e2e" }, kind: "staff.added", summary: "Internal only", workspace: { id: mango.id, name: mango.name, ownerSummary: words }, reason: "Testing" });
    expect((await send(platformHost, `/log?workspace=${mango.id}`, { cookie: ownerCookie })).body).toContain("Internal only");

    const staffCookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const changes = await send(adminHost, "/midnight-mango/band-cms-changes", { cookie: staffCookie });
    expect(changes.body).toContain(words);
    expect(changes.body).not.toContain("Internal only");
  });

  it("lists and shows Workspaces to both roles", async () => {
    const [mango] = await getDb().select().from(workspaces).where(eq(workspaces.slug, "midnight-mango"));
    const found = await send(platformHost, "/workspaces?q=undertones", { cookie: ownerCookie });
    expect(found.body).toContain(`href="/workspaces/${mango.id}"`);
    expect((await send(platformHost, "/workspaces?q=zzqqxx", { cookie: ownerCookie })).body).not.toContain(`href="/workspaces/${mango.id}"`);
    const detail = await send(platformHost, `/workspaces/${mango.id}`, { cookie: ownerCookie });
    expect(detail.status).toBe(200);
    expect(detail.body).toContain("owner@midnightmango.test");
    expect(detail.body).toContain(`undertones.${platformDomain}`);
    expect((await send(platformHost, "/workspaces/not-an-id", { cookie: ownerCookie })).status).toBe(404);
  });

  it("creates a Workspace and invites its owner, who signs in there", async () => {
    const slug = `pilot-${run}`;
    const ownerOf = `boss-${run}@example.com`;
    const created = await send(platformHost, "/workspaces/new/create", { form: { name: `Pilot ${run}`, slug, ownerName: "Boss", ownerEmail: ownerOf }, cookie: ownerCookie });
    expect(created.headers.location).toMatch(/^\/workspaces\/[0-9a-f-]{36}\?created=1$/);
    const detail = await send(platformHost, created.headers.location as string, { cookie: ownerCookie });
    expect(detail.body).toContain(`${ownerOf}, invited`);
    expect((await send(platformHost, "/workspaces/new/create", { form: { name: "Again", slug, ownerEmail: ownerOf }, cookie: ownerCookie })).headers.location).toBe("/workspaces/new?error=address-taken&field=slug");

    const invitation = (await emailsTo(ownerOf)).at(-1)!;
    expect(invitation).toMatchObject({ kind: "invitation" });
    const link = new URL(invitation.link);
    expect(link.host).toBe(adminHost);
    const cookie = await signInWithLink(slug, link);
    const home = await send(adminHost, `/${slug}`, { cookie });
    expect(home.status).toBe(200);
    expect(home.body).toContain(`Pilot ${run}`);
    expect((await send(platformHost, created.headers.location as string, { cookie: ownerCookie })).body).not.toContain(`${ownerOf}, invited`);
    pilot = { id: /\/workspaces\/([0-9a-f-]{36})/.exec(created.headers.location as string)![1], cookie };
  });

  it("makes a Site free on a Plan, with a reason its owners see", async () => {
    const [artist] = await getDb().insert(artists).values({ workspaceId: pilot.id, name: `Pilot Band ${run}` }).returning();
    const [site] = await getDb().insert(sites).values({ artistId: artist.id, name: `Pilot Site ${run}`, subdomain: `pilot-site-${run}` }).returning();
    const screen = `/workspaces/${pilot.id}/sites/${site.id}`;
    expect((await send(platformHost, `/workspaces/${pilot.id}`, { cookie: ownerCookie })).body).toContain(`href="${screen}"`);
    expect((await send(platformHost, screen, { cookie: ownerCookie })).status).toBe(200);

    const nextYear = `${new Date().getUTCFullYear() + 1}-12-10`;
    const missing = await send(platformHost, `${screen}/billing`, { form: { plan: "pro", freeUntil: nextYear, reason: " " }, cookie: ownerCookie });
    expect(missing.headers.location).toBe(`${screen}?error=reason-missing&field=reason&plan=pro&freeUntil=${nextYear}`);
    expect((await send(platformHost, missing.headers.location as string, { cookie: ownerCookie })).body).toContain(`value="${nextYear}"`);
    const saved = await send(platformHost, `${screen}/billing`, { form: { plan: "pro", freeUntil: nextYear, reason: "Pilot terms" }, cookie: ownerCookie });
    expect(saved.headers.location).toBe(`${screen}?saved=1`);
    const [after] = await getDb().select().from(sites).where(eq(sites.id, site.id));
    expect(after.plan).toBe("pro");
    expect(after.freeUntil).not.toBeNull();

    const changes = await send(adminHost, `/pilot-${run}/band-cms-changes`, { cookie: pilot.cookie });
    expect(changes.body).toContain(`Band CMS made Pilot Site ${run} free until 10 December ${new Date().getUTCFullYear() + 1} and put it on Pro (was Standard)`);
    expect(changes.body).toContain("Pilot terms");

    const back = { plan: "standard", freeUntil: "", reason: "Pilot over" };
    expect((await send(platformHost, `${screen}/billing`, { form: back, cookie: ownerCookie })).headers.location).toBe(`${screen}?error=standard-needs-confirming&field=confirmedStandard&plan=standard`);
    expect((await send(platformHost, `${screen}/billing`, { form: { ...back, confirmedStandard: "yes" }, cookie: ownerCookie })).headers.location).toBe(`${screen}?saved=1`);
    expect((await send(platformHost, `${screen}/billing`, { form: { ...back, confirmedStandard: "yes" }, cookie: ownerCookie })).headers.location).toBe(`${screen}?unchanged=1`);
  });

  it("gives a Workspace free AI builds, with a reason its owners see", async () => {
    const refused = await send(platformHost, `/workspaces/${pilot.id}/free-builds`, { form: { count: "50", reason: "Pilot" }, cookie: ownerCookie });
    expect(refused.headers.location).toBe(`/workspaces/${pilot.id}?form=ai&error=free-builds-invalid&field=count&count=50#ai`);
    const given = await send(platformHost, `/workspaces/${pilot.id}/free-builds`, { form: { count: "2", reason: "Pilot terms" }, cookie: ownerCookie });
    expect(given.headers.location).toBe(`/workspaces/${pilot.id}?given=1#ai`);
    expect((await send(platformHost, `/workspaces/${pilot.id}`, { cookie: ownerCookie })).body).toMatch(/Free builds left<\/dt><dd>2<\/dd>/);
    const changes = await send(adminHost, `/pilot-${run}/band-cms-changes`, { cookie: pilot.cookie });
    expect(changes.body).toContain("Band CMS gave you 2 free builds of the AI site creator, to use on Sites of your choosing (2 left)");
  });

  it("suspends a Workspace by hand: its Sites go offline and its admin takes no changes but paying", async () => {
    const [site] = await getDb().select().from(sites).where(eq(sites.subdomain, `pilot-site-${run}`));
    const refused = await send(platformHost, `/workspaces/${pilot.id}/suspend`, { form: { reason: "" }, cookie: ownerCookie });
    expect(refused.headers.location).toBe(`/workspaces/${pilot.id}?form=standing&error=reason-missing&field=reason#standing`);
    const suspended = await send(platformHost, `/workspaces/${pilot.id}/suspend`, { form: { reason: "Checking a report" }, cookie: ownerCookie });
    expect(suspended.headers.location).toBe(`/workspaces/${pilot.id}?suspended=1#standing`);

    const offline = await send(`${site.subdomain}.${platformDomain}`, "/");
    expect(offline.status).toBe(503);
    expect(offline.body).toContain("This site is temporarily unavailable");
    const blocked = await send(adminHost, `/pilot-${run}/artists`, { form: { name: "New band" }, cookie: pilot.cookie });
    expect(blocked.status).toBe(403);
    expect(blocked.body).toContain("This Workspace is suspended");
    const autosave = await send(adminHost, `/pilot-${run}/artists`, { form: { name: "New band" }, cookie: pilot.cookie, headers: { accept: "application/json" } });
    expect(JSON.parse(autosave.body)).toMatchObject({ error: "workspace-suspended" });
    const billing = await send(adminHost, `/pilot-${run}/billing`, { cookie: pilot.cookie });
    expect(billing.status).toBe(200);
    expect(billing.body).toContain("Band CMS has suspended this Workspace");
    expect((await send(adminHost, `/pilot-${run}/band-cms-changes`, { cookie: pilot.cookie })).body).toContain("Checking a report");

    expect((await send(platformHost, `/workspaces/${pilot.id}/lift`, { form: { reason: "All fine" }, cookie: ownerCookie })).headers.location).toBe(`/workspaces/${pilot.id}?lifted=1#standing`);
    const [after] = await getDb().select().from(workspaces).where(eq(workspaces.id, pilot.id));
    expect(after.suspendedAt).toBeNull();
  });

  it("views a Workspace as an owner, read-only, once an owner gives Support access (ADR 0013)", async () => {
    const slug = `pilot-${run}`;
    const viewAsCookie = (res: HttpResponse) => [res.headers["set-cookie"] ?? []].flat().find((c) => c.startsWith("bandcms_view_as="))?.split(";")[0] ?? "";
    /** Start a View as from the Platform admin and follow the hand-over link: the admin's View as cookie. */
    const startViewing = async (form: Record<string, string> = {}) => {
      const started = await send(platformHost, `/workspaces/${pilot.id}/view-as`, { method: "POST", form, cookie: ownerCookie });
      const handover = new URL(started.headers.location as string);
      expect(handover.host).toBe(adminHost);
      const landed = await send(adminHost, handover.pathname + handover.search);
      expect(landed.status).toBe(303);
      expect(new URL(landed.headers.location as string, `http://${adminHost}`).pathname).toBe(`/${slug}`);
      // The link works once.
      expect((await send(adminHost, handover.pathname + handover.search)).status).toBe(410);
      return viewAsCookie(landed);
    };

    expect((await send(platformHost, `/workspaces/${pilot.id}/view-as`, { method: "POST", cookie: ownerCookie })).headers.location).toBe(`/workspaces/${pilot.id}?form=view-as&error=support-access-needed#view-as`);
    expect((await send(adminHost, `/${slug}/help/support-access/give`, { method: "POST", cookie: pilot.cookie })).headers.location).toBe(`/${slug}/help?access=given#support-access`);
    const cookie = await startViewing();
    const staffScreen = await send(adminHost, `/${slug}/staff`, { cookie });
    expect(staffScreen.status).toBe(200);
    expect(staffScreen.body).toContain(`Viewing Pilot ${run} as an owner, read-only.`);
    // Every change is refused, even alongside a real owner's session, and so is signing out.
    for (const path of [`/${slug}/artists`, `/${slug}/billing/portal`, `/${slug}/help/send`, `/${slug}/sign-out`]) {
      const refused = await send(adminHost, path, { form: { name: "New band", message: "hi" }, cookie: `${cookie}; ${pilot.cookie}` });
      expect(refused.status, path).toBe(403);
      expect(refused.body, path).toContain("read-only");
    }
    const exited = await send(adminHost, `/${slug}/view-as/exit`, { method: "POST", cookie });
    const back = new URL(exited.headers.location as string);
    expect(back.hostname + back.pathname + back.search).toBe(`${platformHost}/workspaces?view-as=exited`);
    expect((await send(adminHost, `/${slug}/staff`, { cookie })).headers.location).toBe(`/${slug}/view-as/ended`);
    expect((await send(adminHost, `/${slug}/band-cms-changes`, { cookie: pilot.cookie })).body).toContain("viewed your admin as an owner, read-only, with your Support access");

    // Withdrawn, only a Platform owner's emergency with a reason gets in, and the owners are emailed.
    expect((await send(adminHost, `/${slug}/help/support-access/withdraw`, { method: "POST", cookie: pilot.cookie })).headers.location).toBe(`/${slug}/help?access=withdrawn#support-access`);
    expect((await send(platformHost, `/workspaces/${pilot.id}/view-as`, { form: { emergency: "yes", reason: "" }, cookie: ownerCookie })).headers.location).toBe(`/workspaces/${pilot.id}?form=view-as&error=reason-missing&field=reason#view-as`);
    const emergency = await startViewing({ emergency: "yes", reason: "Every page is blank" });
    expect((await send(adminHost, `/${slug}/staff`, { cookie: emergency })).body).toContain("in an emergency");
    expect((await emailsTo(`boss-${run}@example.com`)).at(-1)).toMatchObject({ kind: "workspace-standing", standing: "viewed-as", reason: "Every page is blank" });
    await send(adminHost, `/${slug}/view-as/exit`, { method: "POST", cookie: emergency });
  });

  it("answers a help request from the inbox; the customer's email reply threads back (#276)", async () => {
    const slug = `pilot-${run}`;
    const boss = `boss-${run}@example.com`;
    const message = `Gallery won't save ${run}\nIt spins forever.`;
    expect((await send(adminHost, `/${slug}/help/send`, { form: { page: `/${slug}`, site: "", message }, cookie: pilot.cookie })).status).toBe(303);
    const asked = (await emailsTo(process.env.SUPPORT_EMAIL ?? "support@bandcms.localhost")).at(-1) as unknown as { inboxLink: string };
    const inbox = await send(platformHost, `/help-requests?q=${encodeURIComponent(`Gallery won't save ${run}`)}`, { cookie: ownerCookie });
    expect(inbox.body).toContain(`Gallery won&#x27;t save ${run}`);
    const path = new URL(asked.inboxLink).pathname;
    expect(inbox.body).toContain(`href="${path}"`);

    expect((await send(platformHost, `${path}/reply`, { form: { body: " " }, cookie: ownerCookie })).headers.location).toBe(`${path}?form=reply&error=help-reply-missing&field=body#reply`);
    expect((await send(platformHost, `${path}/reply`, { form: { body: "Which gallery?" }, cookie: ownerCookie })).headers.location).toBe(`${path}?replied=waiting`);
    const reply = (await emailsTo(boss)).at(-1) as unknown as { kind: string; replyTo: string; body: string; link: string };
    expect(reply).toMatchObject({ kind: "help-reply", body: "Which gallery?" });
    expect(new URL(reply.link).pathname).toBe(`/${slug}/help/requests/${path.split("/").at(-1)}`);

    const inbound = (payload: object, secret = process.env.INBOUND_EMAIL_SECRET ?? "") =>
      send(adminHost, "/_email/inbound", { method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${secret}` }, body: JSON.stringify(payload) });
    expect((await inbound({ from: boss, to: [reply.replyTo], text: "x" }, "wrong")).status).toBe(403);
    const threaded = await inbound({ from: `Boss <${boss}>`, to: [reply.replyTo], subject: "Re: hi", text: "The summer one.\n\nOn Tue, LL wrote:\n> Which gallery?" });
    expect(JSON.parse(threaded.body)).toEqual({ result: "attached" });
    const thread = await send(platformHost, path, { cookie: ownerCookie });
    expect(thread.body).toContain("The summer one.");
    expect(thread.body).not.toContain("&gt; Which gallery?");

    // The customer sees it under Get help, and can answer there too.
    const own = new URL(reply.link).pathname;
    expect((await send(adminHost, `/${slug}/help`, { cookie: pilot.cookie })).body).toContain(`href="${own}"`);
    expect((await send(adminHost, own, { cookie: pilot.cookie })).body).toContain("Which gallery?");
    expect((await send(adminHost, `${own}/reply`, { form: { message: "Any news?" }, cookie: pilot.cookie })).headers.location).toBe(`${own}?sent=1`);
    expect((await send(platformHost, path, { cookie: ownerCookie })).body).toContain("Any news?");
    expect((await send(platformHost, `${path}/status`, { form: { status: "closed" }, cookie: ownerCookie })).headers.location).toBe(`${path}?status=closed`);
  });

  it("shows AI spend, takes a budget, and pauses the AI site creator for a Workspace (#277)", async () => {
    const slug = `pilot-${run}`;
    const business = await send(platformHost, "/business", { cookie: ownerCookie });
    expect(business.status).toBe(200);
    expect(business.body).toContain("Monthly recurring revenue");
    const spend = await send(platformHost, "/ai-spend", { cookie: ownerCookie });
    expect(spend.status).toBe(200);
    expect(spend.body).toContain("AI spend");
    expect((await send(platformHost, "/ai-spend/budget", { form: { budget: "lots" }, cookie: ownerCookie })).headers.location).toBe("/ai-spend?form=budget&error=ai-budget-invalid&field=budget&budget=lots#budget");

    const [site] = await getDb().select().from(sites).where(eq(sites.subdomain, `pilot-site-${run}`));
    expect((await send(platformHost, `/workspaces/${pilot.id}/ai-pause`, { form: { paused: "yes", reason: "" }, cookie: ownerCookie })).headers.location).toBe(`/workspaces/${pilot.id}?form=ai-pause&error=reason-missing&field=reason#ai`);
    expect((await send(platformHost, `/workspaces/${pilot.id}/ai-pause`, { form: { paused: "yes", reason: "Checking spend" }, cookie: ownerCookie })).headers.location).toBe(`/workspaces/${pilot.id}?ai-paused=1#ai`);
    const refused = await send(adminHost, `/${slug}/sites/${site.id}/design/start`, { form: { brief: "Punk" }, cookie: pilot.cookie });
    expect(refused.headers.location).toContain("error=ai-paused");
    expect((await send(adminHost, `/${slug}/band-cms-changes`, { cookie: pilot.cookie })).body).toContain("Band CMS paused the AI site creator for this Workspace");
    expect((await send(platformHost, `/workspaces/${pilot.id}/ai-pause`, { form: { paused: "no", reason: "Fine" }, cookie: ownerCookie })).headers.location).toBe(`/workspaces/${pilot.id}?ai-running=1#ai`);
  });

  it("lets an owner close their Workspace, which a Platform owner can reopen", async () => {
    const slug = `closing-${run}`;
    const email = `closer-${run}@example.com`;
    const created = await send(platformHost, "/workspaces/new/create", { form: { name: `Closing ${run}`, slug, ownerName: "Closer", ownerEmail: email }, cookie: ownerCookie });
    const workspaceId = /\/workspaces\/([0-9a-f-]{36})/.exec(created.headers.location as string)![1];
    const cookie = await signInWithLink(slug, new URL((await emailsTo(email)).at(-1)!.link));
    expect((await send(adminHost, `/${slug}/billing?close=1`, { cookie })).body).toContain(`Type Closing ${run} to confirm`);
    expect((await send(adminHost, `/${slug}/billing/close`, { form: { confirmName: "nope" }, cookie })).headers.location).toContain("close-name-wrong");
    expect((await send(adminHost, `/${slug}/billing/close`, { form: { confirmName: `Closing ${run}` }, cookie })).headers.location).toBe(`/${slug}/`);
    const shut = await send(adminHost, `/${slug}/billing`, { cookie });
    expect(shut.status).toBe(403);
    expect(shut.body).toContain("This Workspace is closed");
    expect((await send(adminHost, `/${slug}/sign-out`, { method: "POST", cookie })).status).toBe(303);
    expect((await emailsTo(email)).at(-1)).toMatchObject({ kind: "workspace-standing", standing: "closed" });

    const detail = await send(platformHost, `/workspaces/${workspaceId}`, { cookie: ownerCookie });
    expect(detail.body).toContain("Reopen Workspace");
    expect((await send(platformHost, `/workspaces/${workspaceId}/reopen`, { form: { reason: "They changed their mind" }, cookie: ownerCookie })).headers.location).toBe(`/workspaces/${workspaceId}?reopened=1#closing`);
    const [after] = await getDb().select().from(workspaces).where(eq(workspaces.id, workspaceId));
    expect(after.closedAt).toBeNull();
  });

  it("signs out", async () => {
    await addPlatformStaff(getDb(), { email: `signout-${run}@bandcms.test`, name: "Sign Out", role: "support" }, TEST_ACTOR);
    const { cookie } = await firstSignIn(`signout-${run}@bandcms.test`);
    await send(platformHost, "/sign-out", { method: "POST", cookie });
    expect((await send(platformHost, "/", { cookie })).headers.location).toBe("/sign-in");
  });
});

describe("Platform admin in a browser", () => {
  let browser: Browser;
  const passkeyEmail = `passkey-${run}@bandcms.test`;
  const a11yEmail = (scheme: string) => `a11y-${scheme}-${run}@bandcms.test`;

  beforeAll(async () => {
    browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
      args: [`--host-resolver-rules=MAP *.${platformDomain} ${baseUrl.hostname}`],
    });
    await addPlatformStaff(getDb(), { email: passkeyEmail, name: "Passkey Person", role: "support" }, TEST_ACTOR);
    for (const scheme of ["light", "dark"]) await addPlatformStaff(getDb(), { email: a11yEmail(scheme), name: "Access Checker", role: "owner" }, TEST_ACTOR);
  });
  afterAll(async () => {
    await browser?.close();
  });

  async function openLink(page: Page, email: string) {
    await page.goto(platform("/sign-in"));
    await page.getByLabel("Email address").fill(email);
    await page.getByRole("button", { name: "Email me a sign-in link" }).click();
    await page.getByText("a sign-in link is on its way").waitFor();
    await page.goto((await latestLinkFor(email)).href.replace(/^https?:\/\/[^/]+/, platform("")));
    await page.getByRole("button", { name: "Continue" }).click();
    await page.waitForURL(platform("/sign-in/second-step"));
  }

  it("sets up a passkey on first sign-in and signs in with it after", async () => {
    const context = await browser.newContext();
    const page = await context.newPage();
    const cdp = await context.newCDPSession(page);
    await cdp.send("WebAuthn.enable");
    await cdp.send("WebAuthn.addVirtualAuthenticator", {
      options: { protocol: "ctap2", transport: "internal", hasResidentKey: true, hasUserVerification: true, isUserVerified: true, automaticPresenceSimulation: true },
    });

    await openLink(page, passkeyEmail);
    await page.getByRole("button", { name: "Make a passkey" }).click();
    await page.waitForURL(platform("/"));
    await expect(page.getByRole("heading", { name: "Hello, Passkey Person" }).isVisible()).resolves.toBe(true);

    await page.getByRole("button", { name: /Passkey Person/ }).click();
    await page.getByRole("button", { name: "Sign out" }).click();
    await page.waitForURL(platform("/sign-in"));

    await openLink(page, passkeyEmail);
    await expect(page.getByLabel("Code from your authenticator app").count()).resolves.toBe(0);
    await page.getByRole("button", { name: "Use my passkey" }).click();
    await page.waitForURL(platform("/"));
    await context.close();
  });

  async function violations(page: Page, url: string) {
    const res = await page.goto(url);
    expect(res?.status(), url).toBeLessThan(400);
    await page.waitForLoadState("networkidle");
    const results = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`);
  }

  it("passes the accessibility checks in light and dark", async () => {
    for (const colorScheme of ["light", "dark"] as const) {
      const context = await browser.newContext({ colorScheme });
      await context.addCookies([{ name: "bc-admin-theme", value: "system", domain: platformHost, path: "/" }]);
      const page = await context.newPage();
      expect(await violations(page, platform("/sign-in"))).toEqual([]);
      await openLink(page, a11yEmail(colorScheme));
      expect(await violations(page, platform("/sign-in/second-step")), colorScheme).toEqual([]);
      const secret = (await page.locator("[data-totp-secret]").getAttribute("data-totp-secret"))!;
      expect(await violations(page, platform("/sign-in/second-step?error=code-wrong")), colorScheme).toEqual([]);
      await page.getByLabel("Code from your authenticator app").fill(totpCode(secret, totpStep(new Date())));
      await page.getByRole("button", { name: "Finish setting up" }).click();
      await page.waitForURL(platform("/"));
      const [mango] = await getDb().select().from(workspaces).where(eq(workspaces.slug, "midnight-mango"));
      const [undertones] = await getDb().select().from(sites).where(eq(sites.subdomain, "undertones"));
      const siteScreen = `/workspaces/${mango.id}/sites/${undertones.id}`;
      const plusOwner = await givenWorkspace(getDb(), { name: `A11y ${colorScheme} ${run}`, slug: `a11y-${colorScheme}-${run}` });
      const [plusArtist] = await getDb().insert(artists).values({ workspaceId: plusOwner.id, name: "A11y Band" }).returning();
      const [plusSite] = await getDb().insert(sites).values({ artistId: plusArtist.id, name: "A11y Site", subdomain: `a11y-${colorScheme}-${run}`, plan: "pro" }).returning();
      const plusScreen = `/workspaces/${plusOwner.id}/sites/${plusSite.id}`;
      const [help] = await getDb().select({ id: helpRequests.id }).from(helpRequests).limit(1);
      for (const path of [...(help ? [`/help-requests/${help.id}`, `/help-requests/${help.id}?form=reply&error=help-reply-missing&field=body`] : []), "/", "/workspaces", "/workspaces?q=zzqqxx", `/workspaces/${mango.id}`, `/workspaces/${mango.id}?form=ai&error=free-builds-invalid&field=count&count=50`, `/workspaces/${mango.id}?form=standing&error=reason-missing&field=reason`, `/workspaces/${mango.id}?form=view-as&error=reason-missing&field=reason`, "/workspaces?view-as=ended", siteScreen, `${siteScreen}?error=date-not-future&field=freeUntil&freeUntil=2020-01-01`, `${siteScreen}?saved=1`, `/workspaces/${plusOwner.id}?form=closing&error=close-not-confirmed&field=understood`, `${plusScreen}?error=standard-needs-confirming&field=confirmedStandard&plan=standard`, "/workspaces/new", "/workspaces/new?error=address-taken&field=slug", "/help-requests", "/help-requests?status=new", "/business", "/ai-spend", "/ai-spend?form=budget&error=ai-budget-invalid&field=budget&budget=lots", `/workspaces/${mango.id}?form=ai-pause&error=reason-missing&field=reason`, "/log", "/staff/new", "/staff/new?error=email-taken&field=email", "/staff"]) {
        expect(await violations(page, platform(path)), `${colorScheme} ${path}`).toEqual([]);
      }
      const memberHref = await page.locator('main a[href^="/staff/"]:not([href="/staff/new"])').first().getAttribute("href");
      for (const query of ["", "?confirm=remove", "?confirm=reset"]) {
        expect(await violations(page, platform(`${memberHref}${query}`)), `${colorScheme} member ${query}`).toEqual([]);
      }
      // The second step for someone who has one.
      await page.getByRole("button", { name: /Access Checker/ }).click();
      await page.getByRole("button", { name: "Sign out" }).click();
      await openLink(page, a11yEmail(colorScheme));
      expect(await violations(page, platform("/sign-in/second-step")), `${colorScheme} code`).toEqual([]);
      await context.close();
    }
  }, 180_000);
});
