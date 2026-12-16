import AxeBuilder from "@axe-core/playwright";
import sharp from "sharp";
import { chromium, type Browser, type BrowserContext, type Page } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseUrl, platformDomain, send } from "./http";
import { adminHost, latestLinkFor, signInAs } from "./outbox";
import { grantCreator, grantStepPack } from "@/ai/creator-purchase";
import { getDb } from "@/db/client";
import { DEFAULT_PAGES } from "@/wireframes/wireframes";
import { and, eq } from "drizzle-orm";
import { helpMessages, helpRequests, pages, staff, viewAsSessions, workspaces } from "@/db/schema";
import { addPlatformStaff } from "@/platform/platform-staff";
import { VIEW_AS_COOKIE } from "@/platform/view-as";
import { hashToken, newToken } from "@/security/tokens";

/**
 * WCAG 2.2 AA checks (docs/adr/0006-wcag-2-2-aa-for-all-ui.md) of every admin screen and a Site Page,
 * in a real browser against the running app. Locally, set PLAYWRIGHT_CHROMIUM_PATH
 * if Playwright's own browser is not installed.
 */
const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];
const port = baseUrl.port ? `:${baseUrl.port}` : "";
const admin = (path: string) => `${baseUrl.protocol}//${adminHost}${port}${path}`;

let browser: Browser;
let signedIn: BrowserContext;
let signedOut: BrowserContext;
let signedInDark: BrowserContext;
let signedInPhone: BrowserContext;
let signedOutSystemDark: BrowserContext;
let undertonesId = "";
let wizardAskedPath = "";
let wizardFreshPath = "";
let wizardBuildPath = "";
let wizardPath = "";
let sitePath = "";
let builderPath = "";
let componentId = "";
let previewUrl = "";
let designSessionScreen = "";
let designWaitingScreen = "";
let designPreviewUrl = "";
let designConfirmScreen = "";
let refineScreen = "";
let askingRefineScreen = "";
let wizardAsksPath = "";
let redesignPath = "";
let redesignBuildPath = "";
let mediaItemPath = "";
let inviteeId = "";
let newsPostPath = "";
let layoutPath = "";
let gigPath = "";
let gigLayoutPreviewUrl = "";
let releasePath = "";
let releaseLayoutPreviewUrl = "";
let galleryPath = "";
let galleryLayoutPreviewUrl = "";
let videoGalleryPath = "";
let memberPath = "";
let pressQuotePath = "";
let approvalId = "";
let sentBackPostPath = "";
const sentBackTitle = `A11y sent back ${Date.now().toString(36)}`;
let videoLayoutPreviewUrl = "";
let songPath = "";
let songLayoutPreviewUrl = "";
let layoutPreviewUrl = "";
let framePath = "";
let framePreviewUrl = "";
const inviteeEmail = `a11y-${Date.now().toString(36)}@example.com`;
let ownerCookie = "";
const fanEmail = `a11y-fan-${Date.now().toString(36)}@example.com`;
let fanPath = "";
let enquiryPath = "";
let enquiryBuilderPath = "";
let importPath = "";
let importedPath = "";
let enquiryPageUrl = "";
let videoPicksPageUrl = "";
let plusSiteId = "";
let launchBuilder = "";
let newsBuilder = "";
let launchPreviewUrl = "";
let helpRequestPath = "";
const siteSubdomain = (label: string) => `a11y-${label}-${Date.now().toString(36)}`.slice(0, 63);
/** Two Sites added from the Artist screen, so built from the default wireframes: one moved to Plus, one for Design with AI. */
const addedSites = { plus: siteSubdomain("plus"), design: siteSubdomain("design") };

async function violations(page: Page, url: string, exclude: string[] = []) {
  const res = await page.goto(url);
  expect(res?.status(), url).toBeLessThan(400);
  // Wait for hydration, which may focus a field or error summary and scroll to it. The focused element
  // must not be hidden under the sticky top bar (WCAG 2.4.11).
  await page.waitForLoadState("networkidle");
  const obscured = await page.evaluate(() => {
    const focused = document.activeElement;
    const bar = document.querySelector("header.sticky");
    if (!focused || focused === document.body || !bar) return false;
    return focused.getBoundingClientRect().top < bar.getBoundingClientRect().bottom;
  });
  expect(obscured, `${url}: focused element under the top bar`).toBe(false);
  // Then check the page from the top: anything scrolled under the sticky bar counts as too small to tap
  // for axe, though scrolling back reveals it.
  await page.evaluate(() => window.scrollTo(0, 0));
  const results = await exclude.reduce((axe, selector) => axe.exclude(selector), new AxeBuilder({ page }).withTags(WCAG_TAGS)).analyze();
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.map((n) => n.target.join(" ")).join(", ")})`);
}

beforeAll(async () => {
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    // Chromium sends *.localhost to this machine; point any other platform domain at the app too.
    args: [`--host-resolver-rules=MAP *.${platformDomain} ${baseUrl.hostname}`],
  });
  ownerCookie = await signInAs("midnight-mango", "owner@midnightmango.test");
  // A help request with a reply from Band CMS, to see under Get help (#276).
  // Kept directly, two hours old: Get help's hourly limit is shared with the other end-to-end tests.
  const [mango] = await getDb().select().from(workspaces).where(eq(workspaces.slug, "midnight-mango"));
  const [owner] = await getDb().select().from(staff).where(eq(staff.email, "owner@midnightmango.test"));
  const [asked] = await getDb().insert(helpRequests).values({ workspaceId: mango.id, staffId: owner.id, message: "Accessibility check", emailStatus: "sent", createdAt: new Date(Date.now() - 2 * 60 * 60 * 1000) }).returning();
  await getDb().insert(helpMessages).values({ helpRequestId: asked.id, fromCustomer: false, authorName: "Band CMS", body: "Thanks, we're on it." });
  helpRequestPath = `/midnight-mango/help/requests/${asked.id}`;
  const [name, value] = ownerCookie.split("=");
  signedIn = await browser.newContext();
  await signedIn.addCookies([{ name, value, domain: adminHost, path: "/midnight-mango" }]);
  signedOut = await browser.newContext();
  signedInPhone = await browser.newContext({ viewport: { width: 320, height: 640 }, hasTouch: true, isMobile: true });
  // In dark mode: with the light desktop pass, every admin screen is checked in both themes.
  await signedInPhone.addCookies([
    { name, value, domain: adminHost, path: "/midnight-mango" },
    { name: "bc-admin-theme", value: "dark", domain: adminHost, path: "/" },
  ]);
  // Dark mode both ways: chosen in the staff menu (the cookie), and followed from the device ("System", the default).
  signedInDark = await browser.newContext();
  await signedInDark.addCookies([
    { name, value, domain: adminHost, path: "/midnight-mango" },
    { name: "bc-admin-theme", value: "dark", domain: adminHost, path: "/" },
  ]);
  signedOutSystemDark = await browser.newContext({ colorScheme: "dark" });

  const staffPage = await send(adminHost, "/midnight-mango/staff/new", { cookie: ownerCookie });
  undertonesId = /for="role:([0-9a-f-]{36})"[^>]*>The Undertones</.exec(staffPage.body)![1];
  // A New Site wizard part-way through (#292).
  const wizard = await send(adminHost, "/midnight-mango/new-site/start", { form: { artist: undertonesId, genre: "Punk" }, cookie: ownerCookie });
  wizardPath = (wizard.headers.location as string).replace(/\/photos$/, "").replace(/^https?:\/\/[^/]+/, "");
  await send(adminHost, `${wizardPath}/purpose/save`, { form: { purpose: "official-site" }, cookie: ownerCookie });
  const ownSite = new FormData();
  ownSite.append("url", "https://theundertones.com");
  ownSite.append("note", "Our site today");
  ownSite.append("tags", "colours");
  ownSite.append("ownSite", "yes");
  ownSite.append("ownSiteConfirmed", "yes");
  await send(adminHost, `${wizardPath}/links/save`, { method: "POST", multipart: ownSite, cookie: ownerCookie });
  // A second wizard whose design questions were asked, and a third not yet asked.
  const asking = await send(adminHost, "/midnight-mango/new-site/start", { form: { artist: undertonesId }, cookie: ownerCookie });
  wizardAskedPath = (asking.headers.location as string).replace(/\/photos$/, "").replace(/^https?:\/\/[^/]+/, "");
  await send(adminHost, `${wizardAskedPath}/purpose/save`, { form: { purpose: "official-site" }, cookie: ownerCookie });
  await send(adminHost, `${wizardAskedPath}/questions/ask`, { method: "POST", cookie: ownerCookie });
  // ...and has its Design directions (#295), with a mix.
  await send(adminHost, `${wizardAskedPath}/features/save`, { form: { features: ["news", "gigs"] }, cookie: ownerCookie });
  await send(adminHost, `${wizardAskedPath}/check/save`, { method: "POST", cookie: ownerCookie });
  await send(adminHost, `${wizardAskedPath}/directions/ask`, { method: "POST", cookie: ownerCookie });
  await send(adminHost, `${wizardAskedPath}/directions/mix`, { form: { instruction: "the colours of 2 with the type of 1" }, cookie: ownerCookie });
  wizardBuildPath = /href="([^"]+\/directions\/[0-9a-f-]{36}\/build)"/.exec((await send(adminHost, `${wizardAskedPath}/directions`, { cookie: ownerCookie })).body)![1];
  // A wizard whose creator asks for a photo before designing (#300).
  const asksWizard = await send(adminHost, "/midnight-mango/new-site/start", { form: { artist: undertonesId }, cookie: ownerCookie });
  wizardAsksPath = (asksWizard.headers.location as string).replace(/\/photos$/, "").replace(/^https?:\/\/[^/]+/, "");
  await send(adminHost, `${wizardAsksPath}/purpose/save`, { form: { purpose: "touring" }, cookie: ownerCookie });
  await send(adminHost, `${wizardAsksPath}/features/save`, { form: { features: ["news"] }, cookie: ownerCookie });
  await send(adminHost, `${wizardAsksPath}/brief/save`, { form: { brief: "Ask for a photo first." }, cookie: ownerCookie });
  await send(adminHost, `${wizardAsksPath}/check/save`, { method: "POST", cookie: ownerCookie });
  await send(adminHost, `${wizardAsksPath}/directions/ask`, { method: "POST", cookie: ownerCookie });
  const fresh = await send(adminHost, "/midnight-mango/new-site/start", { form: { artist: undertonesId }, cookie: ownerCookie });
  wizardFreshPath = (fresh.headers.location as string).replace(/\/photos$/, "").replace(/^https?:\/\/[^/]+/, "");
  await send(adminHost, `${wizardFreshPath}/purpose/save`, { form: { purpose: "touring" }, cookie: ownerCookie });
  const blocked = new FormData();
  blocked.append("url", "https://blocked.example.org");
  await send(adminHost, `${wizardPath}/links/save`, { method: "POST", multipart: blocked, cookie: ownerCookie });
  await send(adminHost, "/midnight-mango/staff/invite", {
    form: { email: inviteeEmail, name: "A11y Check", [`role:${undertonesId}`]: "designer" },
    cookie: ownerCookie,
  });
  const listed = await send(adminHost, "/midnight-mango/staff", { cookie: ownerCookie });
  inviteeId = /\/midnight-mango\/staff\/([0-9a-f-]{36})"[^>]*>A11y Check</.exec(listed.body)![1];

  const home = await send(adminHost, "/midnight-mango", { cookie: ownerCookie });
  sitePath = /href="\/midnight-mango(\/sites\/[0-9a-f-]{36})"/.exec(home.body)![1];
  // Sites added the usual way, showing the Undertones' Content (named to sort after the seeded Site, which other checks use).
  for (const [label, subdomain] of Object.entries(addedSites)) {
    await send(adminHost, `/midnight-mango/artists/${undertonesId}/sites`, { form: { name: `Zz A11y ${label}`, subdomain }, cookie: ownerCookie });
  }
  // The first on Plus: it gets its Link-in-bio page; and a Page with a Countdown.
  const billingPage = (await send(adminHost, "/midnight-mango/billing", { cookie: ownerCookie })).body;
  plusSiteId = /Zz A11y plus<\/td>[\s\S]*?\/billing\/sites\/([0-9a-f-]{36})\/plan/.exec(billingPage)![1];
  await send(adminHost, "/midnight-mango/billing/plan", { form: { site: plusSiteId, plan: "plus" }, cookie: ownerCookie });
  launchBuilder = (await send(adminHost, `/midnight-mango/sites/${plusSiteId}/pages`, { form: { title: "Launch", slug: "launch" }, cookie: ownerCookie })).headers.location as string;
  const countdown = /#c-([0-9a-f-]{36})$/.exec((await send(adminHost, `${launchBuilder}/components`, { form: { type: "countdown" }, cookie: ownerCookie })).headers.location as string)![1];
  await send(adminHost, `${launchBuilder}/components/${countdown}`, {
    form: { date: "2099-01-01", time: "12:00", label: "Out in", units: "seconds", after: "message", afterMessage: "Out now" },
    cookie: ownerCookie,
  });
  await send(adminHost, `${launchBuilder}/publish`, { method: "POST", cookie: ownerCookie });
  // Booked as a Home takeover far ahead, so the Plus Site's home Page is unchanged today.
  await send(adminHost, `${launchBuilder}/takeover`, { form: { takeoverStartsAt: "2099-01-01T09:00", takeoverEndsAt: "2099-01-02T09:00" }, cookie: ownerCookie });
  // The Plus Site's News Page switched to another layout (#299), so its settings offer Undo and Match the look.
  const [plusNews] = await getDb().select({ id: pages.id }).from(pages).where(and(eq(pages.siteId, plusSiteId), eq(pages.path, "/news")));
  newsBuilder = `/midnight-mango/pages/${plusNews.id}`;
  // The Plus Site refined with a step pack, its creator asking a question and for a photo (#300).
  await grantStepPack(getDb(), plusSiteId);
  const refining = await send(adminHost, `/midnight-mango/sites/${plusSiteId}/design/refine`, { method: "POST", cookie: ownerCookie });
  askingRefineScreen = String(refining.headers.location).replace(/^https?:\/\/[^/]+/, "");
  await send(adminHost, `${askingRefineScreen}/step`, { form: { suggestion: "ask me and ask for a photo" }, cookie: ownerCookie });
  await send(adminHost, `${newsBuilder}/layouts/try`, { form: { wireframe: "news-text-index" }, cookie: ownerCookie });
  // The Plus Site redesigned with the New Site wizard (#301), up to building a direction: its News Page's Draft is in the way.
  const redesign = await send(adminHost, `/midnight-mango/sites/${plusSiteId}/look/redesign`, { method: "POST", cookie: ownerCookie });
  redesignPath = String(redesign.headers.location).replace(/\/purpose$/, "").replace(/^https?:\/\/[^/]+/, "");
  await send(adminHost, `${redesignPath}/purpose/save`, { form: { purpose: "official-site" }, cookie: ownerCookie });
  await send(adminHost, `${redesignPath}/check/save`, { method: "POST", cookie: ownerCookie });
  await send(adminHost, `${redesignPath}/directions/ask`, { method: "POST", cookie: ownerCookie });
  redesignBuildPath = /href="([^"]+\/directions\/[0-9a-f-]{36}\/build)"/.exec((await send(adminHost, `${redesignPath}/directions`, { cookie: ownerCookie })).body)![1];
  const launchPreview = await send(adminHost, `${launchBuilder}/preview`, { method: "POST", cookie: ownerCookie });
  launchPreviewUrl = `${baseUrl.protocol}//${addedSites.plus}.${platformDomain}${port}${new URL(launchPreview.headers.location as string).pathname}`;
  // Design with AI offers its three directions (stand-in model) and a mix, so the screen lists them; on a Site of its own, as building changes Drafts.
  const designSiteId = /Zz A11y design<\/td>[\s\S]*?\/billing\/sites\/([0-9a-f-]{36})\/plan/.exec(billingPage)![1];
  const designSitePath = `/sites/${designSiteId}`;
  // Building needs the AI site creator paid for (#215); Stripe isn't set up here, so it is given.
  await grantCreator(getDb(), designSiteId);
  // On Pro too (#216), so the creator screens show its monthly steps beside the creator's.
  await send(adminHost, "/midnight-mango/billing/plan", { form: { site: designSiteId, plan: "pro" }, cookie: ownerCookie });
  const design = await send(adminHost, `/midnight-mango${designSitePath}/design/start`, { form: { brief: "A loud punk band." }, cookie: ownerCookie });
  const designSessionId = /\?session=([0-9a-f-]{36})/.exec(design.headers.location as string)![1];
  const mixed = await send(adminHost, `/midnight-mango${designSitePath}/design/${designSessionId}/mix`, { form: { instruction: "Direction 1 with the type of direction 2." }, cookie: ownerCookie });
  designSessionScreen = mixed.headers.location as string;
  const designScreen = await send(adminHost, designSessionScreen, { cookie: ownerCookie });
  const designPreview = new URL(/href="(https?:\/\/[^"]+\/_design\/[^"]+)"/.exec(designScreen.body)![1]);
  const designDirectionIds = [...designScreen.body.matchAll(/\/design\/[0-9a-f-]{36}\/([0-9a-f-]{36})\/build/g)].map((m) => m[1]);
  await send(adminHost, `/midnight-mango${designSitePath}/design/${designSessionId}/${designDirectionIds[0]}/build`, { method: "POST", form: {}, cookie: ownerCookie });
  designConfirmScreen = `/midnight-mango${designSitePath}/design?session=${designSessionId}&confirm=${designDirectionIds[1]}`;
  const refinePath = `/midnight-mango${designSitePath}/design/${designSessionId}`;
  await send(adminHost, `${refinePath}/step`, { form: { suggestion: "Make the header louder" }, cookie: ownerCookie });
  // Words too (#214): a News post started as a Draft, and a profile proposal waiting for an answer.
  await send(adminHost, `${refinePath}/step`, { form: { suggestion: "Write a news post and a punchier bio" }, cookie: ownerCookie });
  refineScreen = `${refinePath}?step=1`;
  designPreviewUrl = `${baseUrl.protocol}//${designPreview.hostname}${port}${designPreview.pathname}`;
  // A brief whose reference site couldn't be screenshotted (the stand-in turns "blocked." hosts away), waiting for screenshots.
  const waiting = await send(adminHost, `/midnight-mango${designSitePath}/design/start`, { form: { brief: "A folk duo.", site1: "https://blocked.example/", sitenote1: "The calm layout" }, cookie: ownerCookie });
  designWaitingScreen = waiting.headers.location as string;
  // A Saved theme, so the Look screen lists one.
  await send(adminHost, `/midnight-mango${sitePath}/look/saved`, { form: { name: "A11y saved theme", replace: "on" }, cookie: ownerCookie });
  const created = await send(adminHost, `/midnight-mango${sitePath}/pages`, {
    form: { title: "A11y Page", slug: `a11y-${Date.now().toString(36)}` },
    cookie: ownerCookie,
  });
  builderPath = (created.headers.location as string).replace("/midnight-mango", "");
  await send(adminHost, `/midnight-mango${builderPath}/components`, { form: { type: "rich-text" }, cookie: ownerCookie });
  const builder = await send(adminHost, `/midnight-mango${builderPath}`, { cookie: ownerCookie });
  componentId = /id="c-([0-9a-f-]{36})"/.exec(builder.body)![1];
  // A News post for the news screens, and news lists on the previewed Page.
  const news = `/midnight-mango/artists/${undertonesId}/news`;
  newsPostPath = ((await send(adminHost, `${news}/create`, { form: { title: "A11y news" }, cookie: ownerCookie })).headers.location as string).replace("/midnight-mango", "");
  await send(adminHost, `/midnight-mango${newsPostPath}/publish`, {
    form: { title: "A11y news", slug: "", summary: "Checking news is accessible.", body: "Hello.", coverImage: "", tags: "a11y", goLiveAt: "" },
    cookie: ownerCookie,
  });
  // A Gig for the gig screens, on today's date years ago so On this day shows it; gig lists on the previewed Page.
  const gigForm = {
    slug: `a11y-${Date.now().toString(36)}`,
    date: `1979-${new Date().toISOString().slice(5, 10)}`,
    time: "20:00",
    venue: "A11y Hall",
    city: "Belfast",
    country: "UK",
    status: "on-sale",
    ticketUrl: "https://tickets.example/a11y",
    supportActs: "Support",
    setList: "One\nTwo",
    galleryUrl: "/photos",
  };
  const gigCreated = await send(adminHost, `/midnight-mango/artists/${undertonesId}/gigs/create`, { form: gigForm, cookie: ownerCookie });
  gigPath = (gigCreated.headers.location as string).split("?")[0].replace("/midnight-mango", "");
  await send(adminHost, `/midnight-mango${gigPath}/publish`, { form: gigForm, cookie: ownerCookie });
  // Changes to the Gig waiting for Approval, and a News post sent back, for the Approval screens and notices.
  await send(adminHost, `/midnight-mango${gigPath}/submit`, { form: { ...gigForm, venue: "A11y Hall, upstairs" }, cookie: ownerCookie });
  sentBackPostPath = ((await send(adminHost, `${news}/create`, { form: { title: sentBackTitle }, cookie: ownerCookie })).headers.location as string).replace("/midnight-mango", "");
  await send(adminHost, `/midnight-mango${sentBackPostPath}/submit`, { form: { title: sentBackTitle, slug: "", summary: "", body: "", coverImage: "", tags: "" }, cookie: ownerCookie });
  const queue = (await send(adminHost, "/midnight-mango/approvals", { cookie: ownerCookie })).body;
  const sentBackId = new RegExp(String.raw`id="approval-([0-9a-f-]{36})"(?:(?!id="approval-)[\s\S])*?${sentBackTitle}`).exec(queue)![1];
  await send(adminHost, `/midnight-mango/approvals/${sentBackId}/send-back`, { form: { note: "Add a summary." }, cookie: ownerCookie });
  approvalId = /id="approval-([0-9a-f-]{36})"(?:(?!id="approval-)[\s\S])*?A11y Hall, upstairs/.exec(queue)![1];
  // A Release for the release screens and the discography, latest release and streaming links on the previewed Page.
  const releaseForm = {
    title: "A11y Album",
    slug: `a11y-${Date.now().toString(36)}`,
    type: "album",
    releaseDate: "1979-05-13",
    label: "A11y Records",
    artwork: "",
    trackTitle: ["First", "Second"],
    trackLength: ["2:31", ""],
    trackLyrics: ["Words to the first song", ""],
    smartLink: "https://smart.example/a11y",
    preSaveLink: "",
    "stream-spotify": "https://spotify.example/a11y",
    buyLinks: "Vinyl | https://shop.example/a11y",
    story: "## Recording\n\nThe story.",
    personnel: "Someone | vocals",
    credits: "Produced by someone.",
  };
  const releaseCreated = await send(adminHost, `/midnight-mango/artists/${undertonesId}/releases/create`, { form: releaseForm, cookie: ownerCookie });
  releasePath = (releaseCreated.headers.location as string).split("?")[0].replace("/midnight-mango", "");
  await send(adminHost, `/midnight-mango${releasePath}/publish`, { form: releaseForm, cookie: ownerCookie });
  for (const type of ["news-list", "news-latest", "gig-upcoming", "gig-next", "gig-archive", "gig-on-this-day", "release-discography", "release-latest", "release-links", "song-list", "artist-bio", "lineup-grid", "press-quotes", "artist-links", "press-photos", "tech-rider", "booking-contact"]) {
    await send(adminHost, `/midnight-mango${builderPath}/components`, { form: { type }, cookie: ownerCookie });
  }
  const preview = await send(adminHost, `/midnight-mango${builderPath}/preview`, { method: "POST", cookie: ownerCookie });
  // The app answers with the Site's address as the request named it; reach it on the test port.
  const photo = await sharp({ create: { width: 400, height: 300, channels: 3, background: "#225588" } }).png().toBuffer();
  const upload = new FormData();
  upload.append("file", new File([new Uint8Array(photo)], "a11y-check.png", { type: "image/png" }));
  upload.append("tags", "a11y");
  const uploaded = await send(adminHost, `/midnight-mango/artists/${undertonesId}/media/upload`, { method: "POST", multipart: upload, cookie: ownerCookie });
  mediaItemPath = `/artists/${undertonesId}/media/${new URL(uploaded.headers.location as string, "http://x").searchParams.get("added")!}`;
  // A Photo gallery of that image (described first, so it can be published), for the gallery screens and Components.
  const mediaId = mediaItemPath.split("/").pop()!;
  await send(adminHost, `/midnight-mango${mediaItemPath}/save`, { form: { title: "a11y-check", altText: "A blue rectangle", tags: "a11y" }, cookie: ownerCookie });
  const galleryCreated = await send(adminHost, `/midnight-mango/artists/${undertonesId}/photo-galleries/create`, { form: { title: "A11y gallery", date: "1979-12-10" }, cookie: ownerCookie });
  galleryPath = (galleryCreated.headers.location as string).split("?")[0].replace("/midnight-mango", "");
  await send(adminHost, `/midnight-mango${galleryPath}/publish`, {
    form: { title: "A11y gallery", slug: `a11y-${Date.now().toString(36)}`, date: "1979-12-10", cover: "", photoMedia: [mediaId, ""], addPhoto: [], photoCaption: ["On stage", ""], photoCredit: ["Someone", ""] },
    cookie: ownerCookie,
  });
  // A Video gallery of an uploaded video with captions (no embeds: the check runs offline), for its screens and Components.
  const uploadFile = async (name: string, bytes: Uint8Array<ArrayBuffer>, type: string) => {
    const form = new FormData();
    form.append("file", new File([bytes], name, { type }));
    form.append("tags", "a11y");
    const uploaded = await send(adminHost, `/midnight-mango/artists/${undertonesId}/media/upload`, { method: "POST", multipart: form, cookie: ownerCookie });
    return new URL(uploaded.headers.location as string, "http://x").searchParams.get("added")!;
  };
  const videoName = `a11y-video-${Date.now().toString(36)}`;
  const videoId = await uploadFile(`${videoName}.mp4`, new Uint8Array(Buffer.from("\x00\x00\x00\x18ftypmp42\x00\x00\x00\x00", "latin1")), "video/mp4");
  const captionsId = await uploadFile(`${videoName}.vtt`, new TextEncoder().encode("WEBVTT\n\n00:00.000 --> 00:01.000\nHello\n"), "text/vtt");
  const videoCreated = await send(adminHost, `/midnight-mango/artists/${undertonesId}/video-galleries/create`, { form: { title: "A11y videos", date: "1979-12-10" }, cookie: ownerCookie });
  videoGalleryPath = (videoCreated.headers.location as string).split("?")[0].replace("/midnight-mango", "");
  await send(adminHost, `/midnight-mango${videoGalleryPath}/publish`, {
    form: {
      title: "A11y videos",
      slug: `a11y-${Date.now().toString(36)}`,
      date: "1979-12-10",
      description: "Filmed live.",
      cover: mediaId,
      videoSource: ["upload", ""],
      videoRef: [videoId, ""],
      videoTitle: ["Encore", ""],
      videoDescription: ["The last song.", ""],
      videoCaptions: [captionsId, ""],
    },
    cookie: ownerCookie,
  });
  // A Song with notes and lyrics, for its screens and the Song layout.
  const songCreated = await send(adminHost, `/midnight-mango/artists/${undertonesId}/songs/create`, { form: { title: "A11y song" }, cookie: ownerCookie });
  songPath = (songCreated.headers.location as string).split("?")[0].replace("/midnight-mango", "");
  await send(adminHost, `/midnight-mango${songPath}/publish`, {
    form: { title: "A11y song", slug: `a11y-${Date.now().toString(36)}`, writers: "Someone", notes: "## Story\n\nWritten on a bus.", lyrics: "First line\nSecond line\n\nChorus" },
    cookie: ownerCookie,
  });
  // The Artist profile, a Line-up member and a press quote, for their screens and the EPK Components on the previewed Page.
  const artistAdmin = `/midnight-mango/artists/${undertonesId}`;
  await send(adminHost, `${artistAdmin}/profile/save`, {
    form: {
      shortBio: "Checking the profile is accessible.",
      longBio: "## Story\n\nA long bio.",
      genre: "Punk",
      logo: "",
      heroImages: [mediaId],
      socialLinks: "https://www.instagram.com/a11y",
      supporterLinks: "Merch | https://shop.example/a11y",
      pressPhotos: [mediaId],
      techRider: "",
      bookingName: "A11y Bookings",
      bookingEmail: "bookings@example.com",
      bookingPhone: "+44 28 0000 0000",
    },
    cookie: ownerCookie,
  });
  const memberAdded = await send(adminHost, `${artistAdmin}/lineup/create`, { form: { name: "A11y Member", role: "Drums", photo: mediaId, bio: "Plays drums.", current: "on" }, cookie: ownerCookie });
  memberPath = (memberAdded.headers.location as string).split("?")[0].replace("/midnight-mango", "");
  const quoteAdded = await send(adminHost, `${artistAdmin}/press/create`, { form: { outlet: "A11y Weekly", quote: "Very accessible.", link: "https://press.example/a11y", date: "1979-05-01" }, cookie: ownerCookie });
  pressQuotePath = (quoteAdded.headers.location as string).split("?")[0].replace("/midnight-mango", "");
  // Layout and media Components on the previewed Page: a section holding columns, each holding Components.
  const addTo = async (type: string, settings: Record<string, string>, into?: { parent: string; slot: number }) => {
    const added = await send(adminHost, `/midnight-mango${builderPath}/components`, {
      form: { type, ...(into ? { parent: into.parent, slot: String(into.slot) } : {}) },
      cookie: ownerCookie,
    });
    const id = /#c-([0-9a-f-]{36})$/.exec(added.headers.location as string)![1];
    if (Object.keys(settings).length > 0) {
      await send(adminHost, `/midnight-mango${builderPath}/components/${id}`, { form: settings, cookie: ownerCookie });
    }
    return id;
  };
  await addTo("hero-banner", { image: mediaId, heading: "A11y hero", headingLevel: "2", text: "Out now", buttonLabel: "Listen", buttonLink: "/releases", height: "medium" });
  // The picture's own shape with the VHS effect, a fade, social icons and a heading only screen readers read.
  await addTo("hero-banner", { image: mediaId, heading: "A11y VHS hero", headingLevel: "2", hideHeading: "on", height: "photo", effect: "vhs", fade: "on", showSocial: "on", featureNews: "on" });
  // News boxes leaving out the post the hero leads with.
  await addTo("news-latest", { heading: "A11y news", count: "5", layout: "boxes", leaveOutFeatured: "on" });
  const section = await addTo("section", { heading: "A11y section", background: "surface", width: "wide" });
  const columns = await addTo("columns", { count: "2", widths: "equal" }, { parent: section, slot: 0 });
  await addTo("button", { label: "Shop", link: "https://shop.example/a11y", style: "primary", align: "start" }, { parent: columns, slot: 0 });
  await addTo("social-icons", { which: "both", label: "Follow us" }, { parent: columns, slot: 1 });
  await addTo("spacer", { size: "small" });
  await addTo("divider", { width: "wide" });
  await addTo("embed", { address: "https://open.spotify.com/track/4uLU6hMCjMI75M1A2tKUQC", title: "Listen to A11y", size: "compact" });
  await addTo("search-box", { resultsPage: "/search", label: "Search this site" });
  await addTo("site-search", { heading: "Search", pageSize: "10", aboutPage: "/about" });
  // A Fan of the Undertones, for the Fan screens (deleted again afterwards).
  const undertonesHost = `undertones.${platformDomain}`;
  await send(undertonesHost, "/_fans/sign-in", { form: { email: fanEmail, returnPath: "/" }, origin: `http://${undertonesHost}` });
  await send(undertonesHost, "/_fans/confirm", { form: { token: (await latestLinkFor(fanEmail)).searchParams.get("token")! }, origin: `http://${undertonesHost}` });
  const fansList = await send(adminHost, `/midnight-mango/artists/${undertonesId}/fans`, { cookie: ownerCookie });
  fanPath = new RegExp(`href="/midnight-mango(/artists/[0-9a-f-]{36}/fans/[0-9a-f-]{36})"[^>]*>${fanEmail}<`).exec(fansList.body)![1];
  await addTo("fan-club", { heading: "Join the fan club", intro: "Presale codes first.", optInLabel: "Email me news" });
  for (const type of ["membership-card", "presale-codes", "fan-invite", "fan-stories"]) await addTo(type, {});
  // The Site frame's Draft (never published here, so other tests' Sites are unchanged) and its preview.
  const frame = await send(adminHost, `/midnight-mango${sitePath}/frame`, { method: "POST", cookie: ownerCookie });
  framePath = (frame.headers.location as string).replace("/midnight-mango", "");
  const frameBuilder = await send(adminHost, `/midnight-mango${framePath}`, { cookie: ownerCookie });
  const headerId = /id="c-([0-9a-f-]{36})"/.exec(frameBuilder.body)![1];
  await send(adminHost, `/midnight-mango${framePath}/components/${headerId}`, {
    form: {
      navigation: "Home | /\nNews | /news\nTour | /tour",
      shopLabel: "Shop",
      shopLink: "https://shop.example/a11y",
      shopNewTab: "on",
      searchLink: "/search",
      phoneMenu: "full-screen",
      showLogo: "on",
      showName: "on",
    },
    cookie: ownerCookie,
  });
  const bar = await send(adminHost, `/midnight-mango${framePath}/components`, { form: { type: "announcement-bar" }, cookie: ownerCookie });
  const barId = /#c-([0-9a-f-]{36})$/.exec(bar.headers.location as string)?.[1];
  if (barId) {
    await send(adminHost, `/midnight-mango${framePath}/components/${barId}`, { form: { message: "A11y tour announced", linkLabel: "Get tickets", link: "/tour", dismissable: "on" }, cookie: ownerCookie });
  }
  const framePreview = await send(adminHost, `/midnight-mango${framePath}/preview`, { method: "POST", cookie: ownerCookie });
  framePreviewUrl = `${baseUrl.protocol}//undertones.${platformDomain}${port}${new URL(framePreview.headers.location as string).pathname}`;
  previewUrl = `${baseUrl.protocol}//undertones.${platformDomain}${port}${new URL(preview.headers.location as string).pathname}`;
  // The Site's news Detail layout (created once; later runs reuse it) and its preview, filled with the newest post.
  await send(adminHost, `/midnight-mango${sitePath}/detail-layouts`, { form: { contentType: "news" }, cookie: ownerCookie });
  const sitePages = await send(adminHost, `/midnight-mango${sitePath}/layouts`, { cookie: ownerCookie });
  layoutPath = /href="\/midnight-mango(\/pages\/[0-9a-f-]{36})"[^>]*>News post layout</.exec(sitePages.body)![1];
  const layoutPreview = await send(adminHost, `/midnight-mango${layoutPath}/preview`, { method: "POST", cookie: ownerCookie });
  layoutPreviewUrl = `${baseUrl.protocol}//undertones.${platformDomain}${port}${new URL(layoutPreview.headers.location as string).pathname}`;
  await send(adminHost, `/midnight-mango${sitePath}/detail-layouts`, { form: { contentType: "gig" }, cookie: ownerCookie });
  const gigLayoutPath = /href="\/midnight-mango(\/pages\/[0-9a-f-]{36})"[^>]*>Gig layout</.exec((await send(adminHost, `/midnight-mango${sitePath}/layouts`, { cookie: ownerCookie })).body)![1];
  const gigLayoutPreview = await send(adminHost, `/midnight-mango${gigLayoutPath}/preview`, { method: "POST", cookie: ownerCookie });
  gigLayoutPreviewUrl = `${baseUrl.protocol}//undertones.${platformDomain}${port}${new URL(gigLayoutPreview.headers.location as string).pathname}`;
  await send(adminHost, `/midnight-mango${sitePath}/detail-layouts`, { form: { contentType: "release" }, cookie: ownerCookie });
  const releaseLayoutPath = /href="\/midnight-mango(\/pages\/[0-9a-f-]{36})"[^>]*>Release layout</.exec((await send(adminHost, `/midnight-mango${sitePath}/layouts`, { cookie: ownerCookie })).body)![1];
  const releaseLayoutPreview = await send(adminHost, `/midnight-mango${releaseLayoutPath}/preview`, { method: "POST", cookie: ownerCookie });
  releaseLayoutPreviewUrl = `${baseUrl.protocol}//undertones.${platformDomain}${port}${new URL(releaseLayoutPreview.headers.location as string).pathname}`;
  await send(adminHost, `/midnight-mango${sitePath}/detail-layouts`, { form: { contentType: "photo-gallery" }, cookie: ownerCookie });
  const galleryLayoutPath = /href="\/midnight-mango(\/pages\/[0-9a-f-]{36})"[^>]*>Photo gallery layout</.exec((await send(adminHost, `/midnight-mango${sitePath}/layouts`, { cookie: ownerCookie })).body)![1];
  const galleryLayoutPreview = await send(adminHost, `/midnight-mango${galleryLayoutPath}/preview`, { method: "POST", cookie: ownerCookie });
  galleryLayoutPreviewUrl = `${baseUrl.protocol}//undertones.${platformDomain}${port}${new URL(galleryLayoutPreview.headers.location as string).pathname}`;
  await send(adminHost, `/midnight-mango${sitePath}/detail-layouts`, { form: { contentType: "video-gallery" }, cookie: ownerCookie });
  const videoLayoutPath = /href="\/midnight-mango(\/pages\/[0-9a-f-]{36})"[^>]*>Video gallery layout</.exec((await send(adminHost, `/midnight-mango${sitePath}/layouts`, { cookie: ownerCookie })).body)![1];
  const videoLayoutPreview = await send(adminHost, `/midnight-mango${videoLayoutPath}/preview`, { method: "POST", cookie: ownerCookie });
  videoLayoutPreviewUrl = `${baseUrl.protocol}//undertones.${platformDomain}${port}${new URL(videoLayoutPreview.headers.location as string).pathname}`;
  await send(adminHost, `/midnight-mango${sitePath}/detail-layouts`, { form: { contentType: "song" }, cookie: ownerCookie });
  const songLayoutPath = /href="\/midnight-mango(\/pages\/[0-9a-f-]{36})"[^>]*>Song layout</.exec((await send(adminHost, `/midnight-mango${sitePath}/layouts`, { cookie: ownerCookie })).body)![1];
  const songLayoutPreview = await send(adminHost, `/midnight-mango${songLayoutPath}/preview`, { method: "POST", cookie: ownerCookie });
  songLayoutPreviewUrl = `${baseUrl.protocol}//undertones.${platformDomain}${port}${new URL(songLayoutPreview.headers.location as string).pathname}`;
  // A live Page with an Enquiry form, and one enquiry sent with it (deleted again afterwards).
  const enquirySlug = `a11y-enquiry-${Date.now().toString(36)}`;
  const enquiryBuilder = (await send(adminHost, `/midnight-mango${sitePath}/pages`, { form: { title: "Enquiries", slug: enquirySlug }, cookie: ownerCookie })).headers.location as string;
  const enquiryForm = /#c-([0-9a-f-]{36})$/.exec((await send(adminHost, `${enquiryBuilder}/components`, { form: { type: "enquiry-form" }, cookie: ownerCookie })).headers.location as string)![1];
  enquiryBuilderPath = `${enquiryBuilder}?component=${enquiryForm}`;
  await send(adminHost, `${enquiryBuilder}/components/${enquiryForm}`, {
    form: {
      heading: "Book us",
      intro: "Tell us about your event.",
      formName: "Booking",
      fields: "Your name | text | required\nPhone | phone\nDate | date | required\nType of event | choice: Wedding, Festival\nDetails | long text",
      sendTo: "bookings@a11y.test",
      submitLabel: "Send",
      thanks: "Thanks.",
      choosePrompt: "Choose one",
      hints: "",
      privacyText: "We'll use what you send only to answer your enquiry. [Privacy notice](/privacy)",
    },
    cookie: ownerCookie,
  });
  await send(adminHost, `${enquiryBuilder}/publish`, { method: "POST", cookie: ownerCookie });
  enquiryPageUrl = `${baseUrl.protocol}//${undertonesHost}${port}/${enquirySlug}`;
  // Picked videos on a published Page: a YouTube video in an older gallery of its own, so the Video gallery layout preview (the newest gallery) stays offline.
  const pickedCreated = await send(adminHost, `/midnight-mango/artists/${undertonesId}/video-galleries/create`, { form: { title: "A11y picks", date: "1978-01-01" }, cookie: ownerCookie });
  await send(adminHost, `${(pickedCreated.headers.location as string).split("?")[0]}/publish`, {
    form: { title: "A11y picks", slug: `a11y-picks-${Date.now().toString(36)}`, date: "1978-01-01", description: "", cover: "", addLinks: "https://youtu.be/dQw4w9WgXcQ" },
    cookie: ownerCookie,
  });
  const picksSlug = `a11y-picks-${Date.now().toString(36)}`;
  const picksBuilder = (await send(adminHost, `/midnight-mango${sitePath}/pages`, { form: { title: "Videos", slug: picksSlug }, cookie: ownerCookie })).headers.location as string;
  const picks = /#c-([0-9a-f-]{36})$/.exec((await send(adminHost, `${picksBuilder}/components`, { form: { type: "video-picks" }, cookie: ownerCookie })).headers.location as string)![1];
  await send(adminHost, `${picksBuilder}/components/${picks}`, {
    form: { heading: "Videos", picks: "https://www.youtube.com/watch?v=dQw4w9WgXcQ", count: "3", showDates: "on", showDescriptions: "on", moreLink: "/videos", moreLabel: "All videos" },
    cookie: ownerCookie,
  });
  await send(adminHost, `${picksBuilder}/publish`, { method: "POST", cookie: ownerCookie });
  videoPicksPageUrl = `${baseUrl.protocol}//${undertonesHost}${port}/${picksSlug}`;
  const enquiryPage = (await send(undertonesHost, `/${enquirySlug}`)).body;
  const hiddenValue = (name: string) => new RegExp(`name="${name}" value="([^"]*)"`).exec(enquiryPage)![1];
  await new Promise((resolve) => setTimeout(resolve, 3100));
  await send(undertonesHost, "/_enquiry", {
    form: { form: hiddenValue("form"), started: hiddenValue("started"), email: fanEmail, "answer-0": "A11y", "answer-2": "2027-06-01", "answer-4": "Line one\nLine two", returnPath: "/" },
    origin: `http://${undertonesHost}`,
    headers: { "x-forwarded-for": `a11y-${enquirySlug}` },
  });
  // Two spreadsheet imports of Gigs: one waiting at the column step, one run as Drafts (its Gig deleted again afterwards).
  const uploadGigs = async () => {
    const file = new FormData();
    file.set("contentType", "gig");
    file.set("file", new File([`Date,Venue\n2099-01-01,A11y import hall\nnot a date,Nowhere\n`], "gigs.csv", { type: "text/csv" }));
    const uploaded = await send(adminHost, `/midnight-mango/artists/${undertonesId}/import/upload`, { multipart: file, cookie: ownerCookie });
    return (uploaded.headers.location as string).replace("/midnight-mango", "");
  };
  importPath = await uploadGigs();
  importedPath = await uploadGigs();
  await send(adminHost, `/midnight-mango${importedPath}/columns`, { form: { "column-date": "0", "column-venue": "1", publish: "draft" }, cookie: ownerCookie });
  await send(adminHost, `/midnight-mango${importedPath}/run`, { method: "POST", cookie: ownerCookie });
  const enquiryList = await send(adminHost, `/midnight-mango/artists/${undertonesId}/enquiries`, { cookie: ownerCookie });
  enquiryPath = /href="\/midnight-mango(\/artists\/[0-9a-f-]{36}\/enquiries\/[0-9a-f-]{36})"/.exec(enquiryList.body)![1];
});

afterAll(async () => {
  if (mediaItemPath) await send(adminHost, `/midnight-mango${mediaItemPath}/delete/confirm`, { method: "POST", cookie: ownerCookie });
  if (newsPostPath) await send(adminHost, `/midnight-mango${newsPostPath}/delete/confirm`, { method: "POST", cookie: ownerCookie });
  if (gigPath) await send(adminHost, `/midnight-mango${gigPath}/delete/confirm`, { method: "POST", cookie: ownerCookie });
  if (releasePath) await send(adminHost, `/midnight-mango${releasePath}/delete/confirm`, { method: "POST", cookie: ownerCookie });
  if (galleryPath) await send(adminHost, `/midnight-mango${galleryPath}/delete/confirm`, { method: "POST", cookie: ownerCookie });
  if (videoGalleryPath) await send(adminHost, `/midnight-mango${videoGalleryPath}/delete/confirm`, { method: "POST", cookie: ownerCookie });
  if (songPath) await send(adminHost, `/midnight-mango${songPath}/delete/confirm`, { method: "POST", cookie: ownerCookie });
  // Put the shared Undertones profile back to empty: it is live, with no Draft to throw away.
  await send(adminHost, `/midnight-mango/artists/${undertonesId}/profile/save`, { method: "POST", form: {}, cookie: ownerCookie });
  if (memberPath) await send(adminHost, `/midnight-mango${memberPath}/delete/confirm`, { method: "POST", cookie: ownerCookie });
  if (pressQuotePath) await send(adminHost, `/midnight-mango${pressQuotePath}/delete/confirm`, { method: "POST", cookie: ownerCookie });
  if (fanPath) await send(adminHost, `/midnight-mango${fanPath}/delete/confirm`, { method: "POST", cookie: ownerCookie });
  if (enquiryPath) await send(adminHost, `/midnight-mango${enquiryPath}/delete/confirm`, { method: "POST", cookie: ownerCookie });
  if (importedPath) {
    const imported = await send(adminHost, `/midnight-mango/artists/${undertonesId}/gigs?venue=A11y%20import%20hall`, { cookie: ownerCookie });
    for (const [, gig] of imported.body.matchAll(/href="\/midnight-mango(\/artists\/[0-9a-f-]{36}\/gigs\/[0-9a-f-]{36})"/g)) {
      await send(adminHost, `/midnight-mango${gig}/delete/confirm`, { method: "POST", cookie: ownerCookie });
    }
  }
  if (framePath) await send(adminHost, `/midnight-mango${framePath}/discard`, { method: "POST", cookie: ownerCookie });
  if (plusSiteId) await send(adminHost, "/midnight-mango/billing/plan", { form: { site: plusSiteId, plan: "standard", confirm: "1" }, cookie: ownerCookie });
  if (inviteeId) {
    await send(adminHost, `/midnight-mango/staff/${inviteeId}/remove`, { method: "POST", cookie: ownerCookie });
  }
  await browser?.close();
});

describe("accessibility (WCAG 2.2 AA)", () => {
  it.each([
    ["admin home", () => "/midnight-mango"],
    ["Artist", () => `/midnight-mango/artists/${undertonesId}`],
    ["Page builder", () => `/midnight-mango${builderPath}`],
    ["Page builder, a Component chosen and saved", () => `/midnight-mango${builderPath}?component=${componentId}&saved=1`],
    ["Page builder, Page settings tab", () => `/midnight-mango${builderPath}?tab=page`],
    ["Search", () => "/midnight-mango/search?q=the"],
    ["Look", () => `/midnight-mango${sitePath}/look?saved=1`],
    ["Gig, waiting for Approval", () => `/midnight-mango${gigPath}?submitted=1`],
    ["News post sent back", () => `/midnight-mango${sentBackPostPath}`],
    ["Approvals", () => "/midnight-mango/approvals?sentBack=1"],
    ["Media library", () => `/midnight-mango/artists/${undertonesId}/media?uploaded=1`],
    ["Staff and roles", () => "/midnight-mango/staff?invited=1"],
    ["Delete Gig", () => `/midnight-mango${gigPath}/delete`],
  ])("dark mode, signed-in screen: %s", async (_, path) => {
    const page = await signedInDark.newPage();
    expect(await page.goto(admin(path())).then(() => page.locator("[data-theme]").first().getAttribute("data-theme"))).toBe("dark");
    expect(await violations(page, admin(path()))).toEqual([]);
    await page.close();
  });

  it.each([
    ["sign-in", "/midnight-mango/sign-in?failed=1"],
    ["sign-in link landing", "/midnight-mango/sign-in/verify?token=x"],
  ])("dark mode from the device, signed-out screen: %s", async (_, path) => {
    const page = await signedOutSystemDark.newPage();
    expect(await violations(page, admin(path))).toEqual([]);
    await page.close();
  });

  it.each([
    ["sign-in", "/midnight-mango/sign-in"],
    ["sign-in, link sent", "/midnight-mango/sign-in?sent=1"],
    ["sign-in, link failed", "/midnight-mango/sign-in?failed=1"],
    ["sign-in link landing", "/midnight-mango/sign-in/verify?token=x"],
  ])("signed-out screen: %s", async (_, path) => {
    const page = await signedOut.newPage();
    expect(await violations(page, admin(path))).toEqual([]);
    await page.close();
  });

  // Every signed-in admin screen: checked on a desktop in light mode, and on a 320px phone in dark mode (reflow, WCAG 1.4.10, and axe again).
  const ADMIN_SCREENS: [string, () => string][] = [
    ["admin home", () => "/midnight-mango"],
    ["admin home with an error", () => "/midnight-mango?error=name-missing"],
    ["Artist", () => `/midnight-mango/artists/${undertonesId}`],
    ["remove Artist", () => `/midnight-mango/artists/${undertonesId}/remove`],
    ["Staff and roles", () => "/midnight-mango/staff?invited=1"],
    ["Staff member", () => `/midnight-mango/staff/${inviteeId}`],
    ["Site Pages", () => `/midnight-mango${sitePath}`],
    ["Site Pages: Frame and layouts", () => `/midnight-mango${sitePath}/layouts`],
    ["Site Pages: Frame and layouts with a tag error", () => `/midnight-mango${sitePath}/layouts?error=detail-tag-invalid&field=tag`],
    ["Site Pages: Settings", () => `/midnight-mango${sitePath}/settings?main=1`],
    ["New Page with an error", () => `/midnight-mango${sitePath}/new?error=path-invalid`],
    ["Page builder", () => `/midnight-mango${builderPath}`],
    ["Page builder with a setting error", () => `/midnight-mango${builderPath}?error=settings-invalid&field=blocks&component=${componentId}`],
    ["Page builder with a Page settings error", () => `/midnight-mango${builderPath}?error=path-taken&field=slug`],
    ["New Page with a field error", () => `/midnight-mango${sitePath}/new?error=path-invalid&field=slug`],
    ["Look", () => `/midnight-mango${sitePath}/look?saved=1`],
    ["Design with AI", () => `/midnight-mango${sitePath}/design`],
    ["New Site", () => "/midnight-mango/new-site"],
    ["New Site wizard, Artist", () => "/midnight-mango/new-site/artist"],
    ["New Site wizard, Artist with an error", () => "/midnight-mango/new-site/artist?error=wizard-artist-missing&field=artist"],
    ["New Site wizard, photos", () => `${wizardPath}/photos`],
    ["New Site wizard, photos with an error", () => `${wizardPath}/photos?error=wizard-photos-too-many&field=photos`],
    ["New Site wizard, purpose", () => `${wizardPath}/purpose`],
    ["New Site wizard, features", () => `${wizardPath}/features`],
    ["New Site wizard, features with an error", () => `${wizardPath}/features?error=wizard-features-missing&field=features`],
    ["New Site wizard, brief", () => `${wizardPath}/brief`],
    ["New Site wizard, images", () => `${wizardPath}/images`],
    ["New Site wizard, images with an error", () => `${wizardPath}/images?error=wizard-image-missing&field=image`],
    ["New Site wizard, sites (own site and one waiting)", () => `${wizardPath}/links`],
    ["New Site wizard, sites with an error", () => `${wizardPath}/links?error=reference-url-invalid&field=url`],
    ["New Site wizard, design questions (not asked yet)", () => `${wizardFreshPath}/questions`],
    ["New Site wizard, design questions", () => `${wizardAskedPath}/questions`],
    ["New Site wizard, design questions with an error", () => `${wizardAskedPath}/questions?error=wizard-answer-unknown&field=light-dark`],
    ["New Site wizard, design questions when matching our own site", () => `${wizardPath}/questions`],
    ["New Site wizard, check your answers with questions", () => `${wizardAskedPath}/check`],
    ["New Site wizard, check your answers", () => `${wizardPath}/check`],
    ["New Site wizard, Design directions before the answers are checked", () => `${wizardFreshPath}/directions`],
    ["New Site wizard, Design directions", () => `${wizardAskedPath}/directions`],
    ["New Site wizard, Design directions with a mix error", () => `${wizardAskedPath}/directions?error=wizard-mix-missing&field=instruction`],
    ["New Site wizard, build a direction", () => wizardBuildPath],
    ["New Site wizard, build a direction with an error", () => `${wizardBuildPath}?error=address-taken&field=subdomain`],
    ["New Site wizard, delete", () => `${wizardPath}/delete`],
    ["Design with AI with a brief error", () => `/midnight-mango${sitePath}/design?error=brief-missing&field=brief`],
    ["Design with AI after asking the owners to pay", () => `/midnight-mango${sitePath}/design?asked=2#creator`],
    ["Design with AI with directions and a mix", () => designSessionScreen],
    ["Design with AI asking before replacing Drafts", () => designConfirmScreen],
    ["Design with AI waiting for reference screenshots", () => designWaitingScreen],
    ["Design with AI with a reference screenshot error", () => designWaitingScreen.replace("#", "&error=reference-screenshots-missing&field=reference1#")],
    ["Design with AI with a reference site error", () => `/midnight-mango${sitePath}/design?error=reference-url-invalid&field=references`],
    ["Refine with AI with a step", () => refineScreen],
    ["Refine with AI waiting on the creator's asks", () => `${askingRefineScreen}?asked=1`],
    ["Look screen with asks waiting", () => `/midnight-mango/sites/${plusSiteId}/look`],
    ["New Site wizard, the creator asking before its directions", () => `${wizardAsksPath}/directions`],
    ["New Sites with one waiting on you", () => "/midnight-mango/new-site"],
    ["Redesign a Site with the New Site wizard, About the Artist", () => `${redesignPath}/artist`],
    ["Redesign a Site with the New Site wizard, features", () => `${redesignPath}/features`],
    ["Redesign a Site, build a direction over unpublished changes", () => redesignBuildPath],
    ["Redesign a Site, build a direction with an error", () => `${redesignBuildPath}?error=redesign-drafts-in-the-way&field=replaceDrafts`],
    ["Refine with AI with a suggestion error", () => `${refineScreen.split("?")[0]}?error=step-missing&field=suggestion`],
    ["Refine with AI with an aim error", () => `${refineScreen.split("?")[0]}?error=aim-not-found&field=aim`],
    ["Media library", () => `/midnight-mango/artists/${undertonesId}/media?uploaded=1`],
    ["Media library with an error", () => `/midnight-mango/artists/${undertonesId}/media?error=media-unsupported&field=file`],
    ["Media library search", () => `/midnight-mango/artists/${undertonesId}/media?q=nothing-matches`],
    ["Media item", () => `/midnight-mango${mediaItemPath}?saved=1`],
    ["Delete media", () => `/midnight-mango${mediaItemPath}/delete`],
    ["News", () => `/midnight-mango/artists/${undertonesId}/news`],
    ["News post", () => `/midnight-mango${newsPostPath}?published=1`],
    ["News post with an error", () => `/midnight-mango${newsPostPath}?error=go-live-invalid&field=goLiveAt`],
    ["Delete News post", () => `/midnight-mango${newsPostPath}/delete`],
    ["Detail layout builder", () => `/midnight-mango${layoutPath}`],
    ["Site frame builder", () => `/midnight-mango${framePath}`],
    ["Gigs", () => `/midnight-mango/artists/${undertonesId}/gigs`],
    ["Gigs, filtered", () => `/midnight-mango/artists/${undertonesId}/gigs?q=hall&status=draft&year=2099&sort=oldest`],
    ["Gigs, asking before a bulk delete", () => `/midnight-mango/artists/${undertonesId}/gigs?confirm=delete&ids=${gigPath.split("/").pop()}`],
    [
      "Gigs, after a bulk action with refusals",
      () => `/midnight-mango/artists/${undertonesId}/gigs?bulk=publish&done=1&refusedCount=1&refused=${encodeURIComponent('[["A11y Hall","nothing-to-publish"]]')}&bulkError=bulk-too-many`,
    ],
    ["Media library, filtered by alt text, use and year", () => `/midnight-mango/artists/${undertonesId}/media?alt=missing&used=no&year=2026`],
    ["Page settings with a Home takeover booked", () => `${launchBuilder}?tab=page&takeover=booked`],
    ["Page settings with a refused Home takeover", () => `${launchBuilder}?error=takeover-end-before-start&field=takeoverEndsAt`],
    ["Page settings after trying another layout", () => `${newsBuilder}?tab=page&layout=changed`],
    ["Page settings with a refused layout", () => `${newsBuilder}?error=wireframe-unknown&field=wireframe`],
    ["Media library with an item's side panel open", () => `/midnight-mango/artists/${undertonesId}/media?item=${mediaItemPath.split("/").pop()}&saved=1`],
    ["Media side panel with a refused save", () => `/midnight-mango/artists/${undertonesId}/media?item=${mediaItemPath.split("/").pop()}&error=name-missing&field=title`],
    ["Media item after replacing its file", () => `/midnight-mango${mediaItemPath}?replaced=1`],
    ["Media item with a focal point error", () => `/midnight-mango${mediaItemPath}?error=focal-point-invalid&field=focal`],
    ["Media tags", () => `/midnight-mango/artists/${undertonesId}/media/tags`],
    ["Media tags, with a refusal", () => `/midnight-mango/artists/${undertonesId}/media/tags?error=tag-exists&field=name&tag=x`],
    ["Suggested tags", () => `/midnight-mango/artists/${undertonesId}/media/tags/suggestions`],
    ["Media, a close tag refused", () => `/midnight-mango/artists/${undertonesId}/media?error=tag-similar&field=tags&detail=${encodeURIComponent('["a11y check","a11y"]')}`],
    ["Media, untagged only", () => `/midnight-mango/artists/${undertonesId}/media?tagged=none`],
    ["Media, asking before deleting unused", () => `/midnight-mango/artists/${undertonesId}/media?confirm=delete-unused&ids=${mediaItemPath.split("/").pop()}`],
    ["Fans, with tick boxes", () => `/midnight-mango/artists/${undertonesId}/fans`],
    ["News, filtered", () => `/midnight-mango/artists/${undertonesId}/news?q=a11y&status=scheduled&tag=tour`],
    ["Releases, filtered", () => `/midnight-mango/artists/${undertonesId}/releases?type=album&status=live`],
    ["Songs, filtered", () => `/midnight-mango/artists/${undertonesId}/songs?q=kicks&lyrics=with&sort=title`],
    ["Photo galleries, filtered", () => `/midnight-mango/artists/${undertonesId}/photo-galleries?year=1979&status=waiting`],
    ["Video galleries, filtered", () => `/midnight-mango/artists/${undertonesId}/video-galleries?q=live&sort=oldest`],
    ["Artists, filtered", () => "/midnight-mango?q=under&sort=newest"],
    ["Staff, filtered", () => "/midnight-mango/staff?q=owner&kind=owners&sort=name"],
    ["Pages, filtered", () => `/midnight-mango${sitePath}?q=a11y&status=changed&sort=title`],
    ["Media library, filtered", () => `/midnight-mango/artists/${undertonesId}/media?q=a11y&type=image&sort=title`],
    ["Fans, filtered", () => `/midnight-mango/artists/${undertonesId}/fans?q=fan&newsletter=yes&sort=email`],
    ["Press quotes, filtered", () => `/midnight-mango/artists/${undertonesId}/press?q=a11y&sort=outlet`],
    ["Presale codes, filtered", () => `/midnight-mango/artists/${undertonesId}/presale-codes?showing=now&sort=title`],
    ["Enquiries, filtered", () => `/midnight-mango/artists/${undertonesId}/enquiries?email=sent&sort=oldest`],
    ["Fan stories, filtered", () => `/midnight-mango/artists/${undertonesId}/fan-stories?status=pending`],
    ["Approvals, filtered", () => "/midnight-mango/approvals?type=gig&sort=newest"],
    ["Add a Gig", () => `/midnight-mango/artists/${undertonesId}/gigs/new`],
    ["Gig, waiting for Approval", () => `/midnight-mango${gigPath}?submitted=1`],
    ["News post sent back", () => `/midnight-mango${sentBackPostPath}`],
    ["Approvals", () => "/midnight-mango/approvals?sentBack=1"],
    ["Approvals with a note error", () => `/midnight-mango/approvals?error=note-missing&field=note&approval=${approvalId}`],
    ["Gig", () => `/midnight-mango${gigPath}?published=1`],
    ["Gig with an error", () => `/midnight-mango${gigPath}?error=gig-venue-missing&field=venue`],
    ["Delete Gig", () => `/midnight-mango${gigPath}/delete`],
    ["Releases", () => `/midnight-mango/artists/${undertonesId}/releases`],
    ["Add a Release", () => `/midnight-mango/artists/${undertonesId}/releases/new`],
    ["Release", () => `/midnight-mango${releasePath}?published=1`],
    ["Release with a refused tracklist", () => `/midnight-mango${releasePath}?error=release-track-invalid&field=tracks`],
    ["Delete Release", () => `/midnight-mango${releasePath}/delete`],
    ["Photo galleries", () => `/midnight-mango/artists/${undertonesId}/photo-galleries`],
    ["Add a Photo gallery", () => `/midnight-mango/artists/${undertonesId}/photo-galleries/new`],
    ["Photo gallery", () => `/midnight-mango${galleryPath}?published=1`],
    ["Photo gallery with refused photos", () => `/midnight-mango${galleryPath}?error=gallery-photo-invalid&field=photos`],
    ["Delete Photo gallery", () => `/midnight-mango${galleryPath}/delete`],
    ["Order of Photo galleries", () => `/midnight-mango/artists/${undertonesId}/photo-galleries/order?saved=1`],
    ["Order of Video galleries refused", () => `/midnight-mango/artists/${undertonesId}/video-galleries/order?error=gallery-order-invalid`],
    ["Video galleries", () => `/midnight-mango/artists/${undertonesId}/video-galleries`],
    ["Add a Video gallery", () => `/midnight-mango/artists/${undertonesId}/video-galleries/new`],
    ["Video gallery", () => `/midnight-mango${videoGalleryPath}?published=1`],
    ["Video gallery with refused videos", () => `/midnight-mango${videoGalleryPath}?error=video-invalid&field=videos`],
    ["Video gallery with a refused video date", () => `/midnight-mango${videoGalleryPath}?error=video-date-invalid&field=videos&detail=1`],
    ["Delete Video gallery", () => `/midnight-mango${videoGalleryPath}/delete`],
    ["Songs", () => `/midnight-mango/artists/${undertonesId}/songs`],
    ["Add a Song", () => `/midnight-mango/artists/${undertonesId}/songs/new`],
    ["Song", () => `/midnight-mango${songPath}?published=1`],
    ["Song with refused lyrics", () => `/midnight-mango${songPath}?error=lyrics-too-long&field=lyrics`],
    ["Delete Song", () => `/midnight-mango${songPath}/delete`],
    ["Artist profile", () => `/midnight-mango/artists/${undertonesId}/profile?saved=1`],
    ["Line-up", () => `/midnight-mango/artists/${undertonesId}/lineup?reordered=1`],
    ["Add a Line-up member", () => `/midnight-mango/artists/${undertonesId}/lineup/new`],
    ["Line-up member", () => `/midnight-mango${memberPath}?saved=1`],
    ["Delete Line-up member", () => `/midnight-mango${memberPath}/delete`],
    ["Press quotes", () => `/midnight-mango/artists/${undertonesId}/press`],
    ["Add a press quote", () => `/midnight-mango/artists/${undertonesId}/press/new`],
    ["Press quote", () => `/midnight-mango${pressQuotePath}?saved=1`],
    ["Delete press quote", () => `/midnight-mango${pressQuotePath}/delete`],
    ["Look, edit the CSS", () => `/midnight-mango${sitePath}/look/css`],
    ["Look, refused CSS", () => `/midnight-mango${sitePath}/look/css?error=css-syntax&field=customCss&detail=3`],
    ["Privacy and cookies", () => `/midnight-mango${sitePath}/legal?saved=1`],
    ["Redirects", () => `/midnight-mango${sitePath}/redirects?saved=1`],
    ["Redirects refused", () => `/midnight-mango${sitePath}/redirects?error=redirect-invalid&field=redirects&detail=2`],
    ["Page builder, an Enquiry form's questions", () => enquiryBuilderPath],
    ["Site analytics", () => `/midnight-mango${sitePath}/analytics`],
    ["Workspace analytics", () => `/midnight-mango/analytics`],
    ["Mailing list", () => `/midnight-mango/artists/${undertonesId}/mailing-list`],
    ["Enquiries", () => `/midnight-mango/artists/${undertonesId}/enquiries?deleted=1`],
    ["Import from a spreadsheet", () => `/midnight-mango/artists/${undertonesId}/import`],
    ["Import with a refused file", () => `/midnight-mango/artists/${undertonesId}/import?error=import-file-unreadable&field=file`],
    ["Import: match columns", () => `/midnight-mango${importPath}`],
    ["Import: match columns, refused", () => `/midnight-mango${importPath}?error=import-match-required&field=column-venue`],
    ["Import: check rows", () => `/midnight-mango${importPath}/check`],
    ["Import: done", () => `/midnight-mango${importedPath}`],
    ["Enquiry", () => `/midnight-mango${enquiryPath}`],
    ["Delete enquiry", () => `/midnight-mango${enquiryPath}/delete`],
    ["Mailing list with a refused key", () => `/midnight-mango/artists/${undertonesId}/mailing-list?error=mailing-key-invalid&field=apiKey`],
    ["Bandsintown", () => `/midnight-mango/artists/${undertonesId}/bandsintown`],
    ["Look with a refused Saved look name", () => `/midnight-mango${sitePath}/look?error=saved-theme-name-taken&field=name`],
    ["Bandsintown with a refused key", () => `/midnight-mango/artists/${undertonesId}/bandsintown?error=bandsintown-key-invalid&field=apiKey`],
    ["Privacy and cookies with an error", () => `/midnight-mango${sitePath}/legal?error=email-invalid&field=contactEmail`],
    ["Billing", () => "/midnight-mango/billing?interval=1"],
    ["Change a Site's Plan, moving to Standard", () => `/midnight-mango/billing/sites/${plusSiteId}/plan?plan=standard`],
    ["Page builder, a Component chosen and saved", () => `/midnight-mango${builderPath}?component=${componentId}&saved=1`],
    ["Page builder, Page settings tab", () => `/midnight-mango${builderPath}?tab=page&component=${componentId}`],
    ["Search", () => "/midnight-mango/search?q=the"],
    ["Search, nothing found", () => "/midnight-mango/search?q=zzqqxx"],
    ["Get help", () => `/midnight-mango/help?from=${encodeURIComponent(`/midnight-mango${sitePath}/look`)}`],
    ["Get help, sent", () => "/midnight-mango/help?sent=standard"],
    ["Get help with an error", () => "/midnight-mango/help?error=help-message-missing&field=message"],
    ["Help request", () => helpRequestPath],
    ["Help request with an error", () => `${helpRequestPath}?error=help-message-missing&field=message`],
    ["Billing with an error", () => "/midnight-mango/billing?error=billing-not-configured"],
    ["Billing, closing the Workspace", () => "/midnight-mango/billing?close=1&error=close-name-wrong&field=confirmName"],
    ["Changes by Band CMS", () => "/midnight-mango/band-cms-changes"],
    ["Social accounts", () => `/midnight-mango/artists/${undertonesId}/social?error=social-connection-refused`],
  ];

  it.each(ADMIN_SCREENS)("admin screen: %s", async (_, path) => {
    const page = await signedIn.newPage();
    expect(await violations(page, admin(path()))).toEqual([]);
    await page.close();
  });

  it.each(ADMIN_SCREENS)("dark mode on a 320px phone, admin screen: %s", async (_, path) => {
    const page = await signedInPhone.newPage();
    expect(await violations(page, admin(path()))).toEqual([]);
    // Nothing scrolls sideways: the page is no wider than the screen. On failure, say what sticks out.
    const { width, wide } = await page.evaluate(() => {
      const sticksOut = [...document.querySelectorAll("body *")].filter((el) => el.getBoundingClientRect().right > 321 && el.getClientRects().length > 0);
      const innermost = sticksOut.filter((el) => !sticksOut.some((other) => other !== el && el.contains(other)));
      const named = (el: Element) => `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ""}.${[...el.classList].slice(0, 4).join(".")} "${(el.textContent ?? "").trim().slice(0, 30)}"`;
      return { width: document.documentElement.scrollWidth, wide: innermost.slice(0, 3).map(named).join(" | ") };
    });
    expect(width, wide).toBeLessThanOrEqual(320);
    await page.close();
  });

  it("admin screen: Refine with AI with accessibility problems listed", async () => {
    // Faint text the stand-in can't fix (#213). The preview shows that failing design itself, so only the screen around it is checked.
    const refinePath = refineScreen.split("?")[0];
    await send(adminHost, `${refinePath}/step`, { form: { suggestion: "Stubborn low contrast" }, cookie: ownerCookie });
    const page = await signedIn.newPage();
    try {
      await page.goto(admin(refinePath));
      expect(await page.locator("#design-check li").count()).toBeGreaterThan(0);
      expect(await violations(page, admin(`${refinePath}?checked=failed#design-check`), ["#design-preview-frame"])).toEqual([]);
    } finally {
      await page.close();
      await send(adminHost, `${refinePath}/undo`, { method: "POST", form: { to: "2" }, cookie: ownerCookie });
    }
  }, 120_000);

  it.each([
    ["an upload", () => `/midnight-mango/artists/${undertonesId}/media?error=media-unsupported&field=file`, () => "media-file"],
  ])("marks a refused %s as invalid, reads out why, and puts focus on it", async (_, path, fieldIdOf) => {
    const fieldId = fieldIdOf();
    const page = await signedIn.newPage();
    await page.goto(admin(path()));
    const field = await page.evaluate((id) => {
      const el = document.getElementById(id);
      return el && { invalid: el.getAttribute("aria-invalid"), describedBy: el.getAttribute("aria-describedby") ?? "" };
    }, fieldId);
    expect(field, fieldId).toMatchObject({ invalid: "true" });
    expect(field!.describedBy.split(" ")).toContain(`${fieldId}-error`);
    // React applies autoFocus while hydrating, after the load event goto waits for.
    await page.waitForFunction((id) => document.activeElement?.id === id, fieldId, { timeout: 5000 }).catch(() => {});
    expect(await page.evaluate(() => document.activeElement?.id)).toBe(fieldId);
    await page.close();
  });

  it.each([
    ["a News post", () => `/midnight-mango${newsPostPath}?error=slug-taken&field=slug&problems=slug:slug-taken,goLiveAt:go-live-invalid`, ["news-slug", "news-goLiveAt"]],
    ["a Gig", () => `/midnight-mango${gigPath}?error=gig-venue-missing&field=venue&problems=venue:gig-venue-missing,ticketUrl:link-invalid`, ["gig-venue", "gig-ticketUrl"]],
    ["a new Gig", () => `/midnight-mango/artists/${undertonesId}/gigs/new?error=gig-date-invalid&field=date&problems=date:gig-date-invalid,venue:gig-venue-missing`, ["gig-date", "gig-venue"]],
    ["a Release", () => `/midnight-mango${releasePath}?error=title-missing&field=title&problems=title:title-missing,smartLink:release-link-invalid,tracks:release-track-invalid`, ["release-title", "release-smartLink"]],
    ["a Photo gallery", () => `/midnight-mango${galleryPath}?error=gallery-date-invalid&field=date&problems=date:gallery-date-invalid,slug:slug-invalid`, ["gallery-date", "gallery-slug"]],
    ["a Video gallery", () => `/midnight-mango${videoGalleryPath}?error=description-too-long&field=description&problems=description:description-too-long,addLinks:video-link-invalid`, ["video-gallery-description", "video-gallery-addLinks"]],
    ["a Song", () => `/midnight-mango/artists/${undertonesId}/songs/new?error=title-missing&field=title&problems=title:title-missing,slug:slug-invalid`, ["song-title", "song-slug"]],
    ["an Artist profile", () => `/midnight-mango/artists/${undertonesId}/profile?error=image-needs-alt&field=heroImages&problems=heroImages:image-needs-alt,bookingEmail:booking-invalid`, ["profile-heroImages", "profile-bookingEmail"]],
    ["a Line-up member", () => `/midnight-mango${memberPath}?error=name-missing&field=name&problems=name:name-missing,role:name-too-long`, ["member-name", "member-role"]],
    ["a media item", () => `/midnight-mango${mediaItemPath}?error=alt-text-in-use&field=altText&problems=altText:alt-text-in-use,credit:credit-too-long`, ["media-altText", "media-credit"]],
    ["a press quote", () => `/midnight-mango${pressQuotePath}?error=link-invalid&field=link&problems=link:link-invalid,date:date-invalid`, ["press-link", "press-date"]],
    ["Page settings", () => `/midnight-mango${builderPath}?error=path-taken&field=slug&problems=slug:path-taken,seoTitle:seo-title-too-long`, ["page-slug", "page-seoTitle"]],
    ["custom CSS", () => `/midnight-mango${sitePath}/look/css?error=css-syntax&field=customCss&detail=3`, ["look-customCss"]],
    ["a mailing list API key", () => `/midnight-mango/artists/${undertonesId}/mailing-list?error=mailing-key-invalid&field=apiKey`, ["mailing-apiKey"]],
    ["a Saved look name", () => `/midnight-mango${sitePath}/look?error=saved-theme-name-taken&field=name`, ["saved-theme-name"]],
    ["a Bandsintown API key", () => `/midnight-mango/artists/${undertonesId}/bandsintown?error=bandsintown-key-invalid&field=apiKey`, ["bandsintown-apiKey"]],
    ["a contact email", () => `/midnight-mango${sitePath}/legal?error=email-invalid&field=contactEmail`, ["legal-contactEmail"]],
    ["a redirect", () => `/midnight-mango${sitePath}/redirects?error=redirect-invalid&field=redirects&detail=2`, ["redirects"]],
    ["a new Site", () => `/midnight-mango/artists/${undertonesId}?form=site&error=name-missing&field=name&problems=name:name-missing,subdomain:address-invalid`, ["site-name", "site-subdomain"]],
    ["a new Page", () => `/midnight-mango${sitePath}/new?error=title-missing&field=title&problems=title:title-missing,slug:path-invalid`, ["page-title", "page-slug"]],
    ["a spreadsheet upload", () => `/midnight-mango/artists/${undertonesId}/import?error=import-type-invalid&field=contentType&problems=contentType:import-type-invalid,file:import-file-missing`, ["import-contentType", "import-file"]],
    ["an import's columns", () => `/midnight-mango${importPath}?error=import-match-required&field=column-date&problems=column-date:import-match-required,column-venue:import-match-required`, ["import-column-date", "import-column-venue"]],
    ["a Staff invitation", () => `/midnight-mango/staff/new?error=email-invalid&field=email&problems=email:email-invalid,name:name-too-long`, ["invite-email", "invite-name"]],
    ["a new presale code", () => `/midnight-mango/artists/${undertonesId}/presale-codes/new?error=presale-title-missing&field=title&problems=title:presale-title-missing,showUntil:presale-date-invalid`, ["presale-title", "presale-showUntil"]],
  ] as [string, () => string, string[]][])("summarises a refused %s, marks each field, puts focus on the summary and passes axe", async (_, path, fieldIds) => {
    const page = await signedIn.newPage();
    expect(await violations(page, admin(path()))).toEqual([]);
    for (const fieldId of fieldIds) {
      const field = await page.evaluate((id) => {
        const el = document.getElementById(id);
        return el && { invalid: el.getAttribute("aria-invalid"), describedBy: el.getAttribute("aria-describedby") ?? "" };
      }, fieldId);
      expect(field, fieldId).toMatchObject({ invalid: "true" });
      expect(field!.describedBy.split(" ")).toContain(`${fieldId}-error`);
      expect(await page.locator(`[data-error-summary] a[href="#${fieldId}"]`).count(), fieldId).toBe(1);
    }
    // The summary takes focus once React has hydrated, after the load event goto waits for.
    await page.waitForFunction(() => document.activeElement?.hasAttribute("data-error-summary"), null, { timeout: 5000 }).catch(() => {});
    expect(await page.evaluate(() => document.activeElement?.hasAttribute("data-error-summary"))).toBe(true);
    expect(await page.title()).toMatch(/^Error: /);
    await page.close();
  });

  it("media library seen as a list", async () => {
    await send(adminHost, "/midnight-mango/list-view", { method: "POST", form: { list: "media", view: "list", back: "" }, cookie: ownerCookie });
    try {
      const page = await signedIn.newPage();
      expect(await violations(page, admin(`/midnight-mango/artists/${undertonesId}/media`))).toEqual([]);
      expect(await page.getByRole("button", { name: "List" }).getAttribute("aria-pressed")).toBe("true");
      await page.close();
    } finally {
      await send(adminHost, "/midnight-mango/list-view", { method: "POST", form: { list: "media", view: "grid", back: "" }, cookie: ownerCookie });
    }
  });

  it("summarises a refused Approval note, linking to that Approval's note box", async () => {
    const page = await signedIn.newPage();
    expect(await violations(page, admin(`/midnight-mango/approvals?error=note-missing&field=note&approval=${approvalId}`))).toEqual([]);
    expect(await page.locator(`[data-error-summary] a[href="#note-${approvalId}"]`).count()).toBe(1);
    expect(await page.getAttribute(`#note-${approvalId}`, "aria-invalid")).toBe("true");
    await page.close();
  });

  it("Site preview of a Page booked as a Home takeover, saying so", async () => {
    const page = await signedOut.newPage();
    expect(await violations(page, launchPreviewUrl)).toEqual([]);
    expect(await page.locator(".bc-preview-note").textContent()).toContain("Home takeover booked");
    await page.close();
  });

  it("Site preview", async () => {
    expect(previewUrl).toContain("/_preview/");
    const page = await signedOut.newPage();
    expect(await violations(page, previewUrl)).toEqual([]);
    await page.close();
  });

  it("Site preview with search results", async () => {
    const page = await signedOut.newPage();
    expect(await violations(page, `${previewUrl}?q=a11y`)).toEqual([]);
    expect(await page.getByRole("search", { name: "Site search" }).count()).toBe(1);
    expect(await page.getByRole("search", { name: "Search this site" }).count()).toBe(1);
    expect(await page.locator(".c-site-search__summary").textContent()).toMatch(/for “a11y”/);
    await page.close();
  });

  it.each([
    ["sent", "?fan=sent"],
    ["invalid email", "?fan=invalid"],
  ])("Site preview with the Fan club form: %s", async (_, query) => {
    const page = await signedOut.newPage();
    expect(await violations(page, `${previewUrl}${query}`)).toEqual([]);
    expect(await page.getByRole("checkbox", { name: "Email me news" }).isChecked()).toBe(false);
    // The message after the form takes focus, so screen readers read it out.
    await expect.poll(() => page.evaluate(() => document.activeElement?.className ?? "")).toMatch(/c-fan-club__(notice|error)/);
    await page.close();
  });

  it.each([
    ["sign-in link landing", "/_fans/verify?token=x"],
    ["used sign-in link", "/_fans/verify?failed=1"],
  ])("Fan club page: %s", async (_, path) => {
    const page = await signedOut.newPage();
    expect(await violations(page, `${baseUrl.protocol}//undertones.${platformDomain}${port}${path}`)).toEqual([]);
    await page.close();
  });

  it.each([
    ["home Page with the cookie banner", "/"],
    ["privacy notice", "/privacy"],
    ["cookie page", "/cookies"],
    ["accessibility statement", "/accessibility"],
  ])("live Site page: %s", async (_, path) => {
    const page = await signedOut.newPage();
    expect(await violations(page, `${baseUrl.protocol}//undertones.${platformDomain}${port}${path}`)).toEqual([]);
    if (path === "/") expect(await page.getByRole("region", { name: "Cookies on this site" }).count()).toBe(1);
    await page.close();
  });

  it("Site preview of the Site frame", async () => {
    const page = await signedOut.newPage();
    expect(await violations(page, framePreviewUrl)).toEqual([]);
    await page.close();
  });

  it("opens and closes the header's full-screen menu on a phone by keyboard, with the skip link first", async () => {
    const page = await signedOut.newPage();
    await page.setViewportSize({ width: 375, height: 700 });
    await page.goto(framePreviewUrl);
    const toggle = page.locator(".c-header__toggle");
    await toggle.waitFor();
    expect(await toggle.getAttribute("aria-expanded")).toBe("false");
    expect(await page.getByRole("link", { name: "News" }).isVisible()).toBe(false);
    await page.keyboard.press("Tab");
    expect(await page.locator(":focus").textContent()).toBe("Skip to content");
    expect(await page.locator(":focus").isVisible()).toBe(true);
    await toggle.focus();
    await page.keyboard.press("Enter");
    expect(await toggle.getAttribute("aria-expanded")).toBe("true");
    expect(await page.getByRole("link", { name: "News" }).isVisible()).toBe(true);
    expect(await toggle.textContent()).toBe("Close");
    // The menu covers the Page: it doesn't scroll behind, and Tab stays in the menu.
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("hidden");
    const opened = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(opened.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    await page.keyboard.press("Tab");
    expect(await page.locator(":focus").textContent()).toBe("Home");
    await page.keyboard.press("Shift+Tab");
    await page.keyboard.press("Shift+Tab");
    expect(await page.locator(":focus").textContent()).toBe("Search");
    await page.keyboard.press("Escape");
    expect(await toggle.getAttribute("aria-expanded")).toBe("false");
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Menu");
    expect(await page.evaluate(() => document.documentElement.style.overflow)).toBe("");
    await page.close();
  });

  it("lets visitors close the announcement bar, which stays closed when the Page loads again", async () => {
    const page = await signedOut.newPage();
    await page.goto(framePreviewUrl);
    const bar = page.locator(".c-announcement-bar");
    await page.getByRole("button", { name: "Close announcement" }).click();
    expect(await bar.isVisible()).toBe(false);
    await page.reload();
    expect(await bar.count()).toBe(1);
    expect(await bar.isVisible()).toBe(false);
    await page.evaluate(() => localStorage.clear());
    await page.close();
  });

  it("Site preview of the news Detail layout", async () => {
    const page = await signedOut.newPage();
    expect(await violations(page, layoutPreviewUrl)).toEqual([]);
    await page.close();
  });

  it("Design direction preview, with Sample content", async () => {
    const page = await signedOut.newPage();
    expect(designPreviewUrl).toContain("/_design/");
    expect(await violations(page, designPreviewUrl)).toEqual([]);
    await page.close();
  });

  it("Site preview of the gig Detail layout", async () => {
    const page = await signedOut.newPage();
    expect(await violations(page, gigLayoutPreviewUrl)).toEqual([]);
    await page.close();
  });

  it("Site preview of the release Detail layout", async () => {
    const page = await signedOut.newPage();
    expect(await violations(page, releaseLayoutPreviewUrl)).toEqual([]);
    await page.close();
  });

  it("Site preview of the Photo gallery layout, with its lightbox open and closed by Escape", async () => {
    const page = await signedOut.newPage();
    expect(await violations(page, galleryLayoutPreviewUrl)).toEqual([]);
    const thumbnail = page.locator(".c-photo-gallery__open").first();
    const lightbox = page.locator("dialog.c-photo-gallery__lightbox");
    // Clicked before hydration the link opens the image itself; try until the dialog opens.
    await expect
      .poll(async () => {
        if (!page.url().startsWith(galleryLayoutPreviewUrl)) await page.goto(galleryLayoutPreviewUrl);
        await thumbnail.click({ timeout: 2000 }).catch(() => {});
        return lightbox.evaluate((d) => (d as HTMLDialogElement).open).catch(() => false);
      }, { timeout: 15000 })
      .toBe(true);
    const opened = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(opened.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Close");
    // Escape closes it and focus goes back to the photo it opened from.
    await page.keyboard.press("Escape");
    expect(await lightbox.evaluate((d) => (d as HTMLDialogElement).open)).toBe(false);
    expect(await page.evaluate(() => document.activeElement?.classList.contains("c-photo-gallery__open"))).toBe(true);
    await page.close();
  });

  it("Site Page with Picked videos, whose pop-up asks for the cookie choice, closes by Escape and returns focus", async () => {
    const page = await signedOut.newPage();
    expect(await violations(page, videoPicksPageUrl)).toEqual([]);
    const poster = page.locator(".c-video-picks__poster").first();
    const dialog = page.locator("dialog.c-video-picks__dialog");
    // Clicked before hydration the link goes to YouTube itself; try until the dialog opens.
    await expect
      .poll(async () => {
        if (!page.url().startsWith(videoPicksPageUrl)) await page.goto(videoPicksPageUrl);
        await poster.click({ timeout: 2000 }).catch(() => {});
        return dialog.evaluate((d) => (d as HTMLDialogElement).open).catch(() => false);
      }, { timeout: 15000 })
      .toBe(true);
    // No cookie choice yet: the pop-up offers it instead of loading YouTube's player.
    expect(await dialog.locator(".c-video-picks__consent").count()).toBe(1);
    expect(await dialog.locator("iframe").count()).toBe(0);
    const opened = await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze();
    expect(opened.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
    expect(await page.evaluate(() => document.activeElement?.textContent)).toBe("Close video");
    await page.keyboard.press("Escape");
    expect(await dialog.evaluate((d) => (d as HTMLDialogElement).open)).toBe(false);
    expect(await page.evaluate(() => document.activeElement?.classList.contains("c-video-picks__poster"))).toBe(true);
    await page.close();
  });

  it("Site preview of the Song layout", async () => {
    const page = await signedOut.newPage();
    expect(await violations(page, songLayoutPreviewUrl)).toEqual([]);
    await page.close();
  });

  it("Site preview of the Video gallery layout", async () => {
    const page = await signedOut.newPage();
    expect(await violations(page, videoLayoutPreviewUrl)).toEqual([]);
    expect(await page.locator("video.c-video-gallery__player track[kind=captions]").count()).toBe(1);
    await page.close();
  });

  it("summarises a refused Component's settings, linking to its fields in the settings panel", async () => {
    const page = await signedIn.newPage();
    const fieldId = `c-${componentId}-blocks`;
    expect(await violations(page, admin(`/midnight-mango${builderPath}?error=settings-invalid&field=blocks&component=${componentId}`))).toEqual([]);
    expect(await page.locator(`[data-error-summary] a[href="#${fieldId}"]`).count()).toBe(1);
    expect(await page.getAttribute(`#${fieldId}`, "aria-invalid")).toBe("true");
    await page.close();
  });

  it("marks an uploaded video refused for captions, reads out which and why, and puts focus on the error summary", async () => {
    const page = await signedIn.newPage();
    await page.goto(admin(`/midnight-mango${videoGalleryPath}?error=video-needs-captions&field=videos&detail=1`));
    await page.waitForFunction(() => document.activeElement?.hasAttribute("data-error-summary"), null, { timeout: 5000 }).catch(() => {});
    expect(await page.evaluate(() => document.activeElement?.hasAttribute("data-error-summary"))).toBe(true);
    const captions = await page.evaluate(() => {
      const el = document.getElementById("video-gallery-video-0-captions");
      return el && { invalid: el.getAttribute("aria-invalid"), describedBy: el.getAttribute("aria-describedby") };
    });
    expect(captions).toEqual({ invalid: "true", describedBy: "video-gallery-videos-error" });
    expect(await page.textContent("#video-gallery-videos-error")).toContain("Video 1: Uploaded videos need captions");
    expect(await page.locator('[data-error-summary] a[href="#video-gallery-videos"]').count()).toBe(1);
    expect((await new AxeBuilder({ page }).withTags(WCAG_TAGS).analyze()).violations.map((v) => v.id)).toEqual([]);
    await page.close();
  });

  it("marks a refused tracklist, reads out why, and links to it from the error summary", async () => {
    const page = await signedIn.newPage();
    await page.goto(admin(`/midnight-mango${releasePath}?error=release-track-invalid&field=tracks`));
    await page.waitForFunction(() => document.activeElement?.hasAttribute("data-error-summary"), null, { timeout: 5000 }).catch(() => {});
    const first = await page.evaluate(() => {
      const el = document.querySelector('[name="trackTitle"]');
      return el && { invalid: el.getAttribute("aria-invalid"), describedBy: el.getAttribute("aria-describedby") };
    });
    expect(first).toEqual({ invalid: "true", describedBy: "release-tracks-error" });
    expect(await page.textContent("#release-tracks-error")).toContain("Give every track a title");
    await page.locator('[data-error-summary] a[href="#release-tracks"]').click();
    expect(await page.evaluate(() => document.activeElement?.id)).toBe("release-tracks");
    await page.close();
  });

  it("reorders tracks with Move down, reads the move out and keeps focus on the track", async () => {
    const page = await signedIn.newPage();
    await page.goto(admin(`/midnight-mango${releasePath}`), { waitUntil: "networkidle" });
    const moveDown = page.getByRole("button", { name: "Move down: First" });
    // Clicked before the editor has hydrated, the button does nothing yet: try again until the rows move.
    await expect
      .poll(async () => {
        await moveDown.click({ timeout: 2000 }).catch(() => {});
        return page.locator('input[name="trackTitle"]').first().inputValue();
      }, { timeout: 15000 })
      .toBe("Second");
    expect(await page.locator('input[name="trackTitle"]').evaluateAll((inputs) => inputs.map((i) => (i as HTMLInputElement).value))).toEqual(["Second", "First"]);
    expect(await page.getByRole("status").filter({ hasText: "moved" }).textContent({ timeout: 5000 })).toBe("First moved to position 2 of 2.");
    // Now last, its Move down is disabled: focus stays on the track, on its Move up (WCAG 2.4.3).
    expect(await page.evaluate(() => document.activeElement?.getAttribute("aria-label"))).toBe("Move up: First");
    await page.close();
  });

  it("Site Page", async () => {
    const page = await signedOut.newPage();
    expect(await violations(page, `${baseUrl.protocol}//undertones.${platformDomain}${port}/`)).toEqual([]);
    await page.close();
  });

  // Every Page a Site added from the Artist screen gets (the default wireframes), with the Undertones' real Content;
  // tests/e2e/wireframes.test.ts checks every Site and Page wireframe with Sample content.
  it.each(DEFAULT_PAGES.map((page) => page.path))("default wireframe Site, Page %s", async (path) => {
    const page = await signedOut.newPage();
    expect(await violations(page, `${baseUrl.protocol}//${addedSites.design}.${platformDomain}${port}${path}`)).toEqual([]);
    await page.close();
  });

  it.each([
    ["Link-in-bio page", "/links"],
    ["Page with a Countdown", "/launch"],
  ])("Plus Site's %s", async (_, path) => {
    const page = await signedOut.newPage();
    const url = `${baseUrl.protocol}//${addedSites.plus}.${platformDomain}${port}${path}`;
    expect(await violations(page, url)).toEqual([]);
    expect(await page.locator(path === "/links" ? ".c-link-list" : ".c-countdown__pause").count()).toBe(1);
    await page.close();
  });

  it.each([
    ["an Enquiry form", () => enquiryPageUrl],
    ["an Enquiry form after sending", () => `${enquiryPageUrl}?enquiry=sent&form=x`],
    ["an Enquiry form that was out of date", () => `${enquiryPageUrl}?enquiry=expired`],
  ])("Site Page with %s", async (_, url) => {
    const page = await signedOut.newPage();
    expect(await violations(page, url())).toEqual([]);
    await page.close();
  });

  it.each([
    ["sign-in", () => "/midnight-mango/sign-in", false],
    ["admin home", () => "/midnight-mango", true],
    ["Artist", () => `/midnight-mango/artists/${undertonesId}`, true],
    ["remove Artist", () => `/midnight-mango/artists/${undertonesId}/remove`, true],
    ["Staff and roles", () => "/midnight-mango/staff", true],
    ["Invite someone", () => "/midnight-mango/staff/new", true],
    ["Add an Artist", () => "/midnight-mango/artists/new", true],
    ["Staff member", () => `/midnight-mango/staff/${inviteeId}`, true],
    ["Site Pages", () => `/midnight-mango${sitePath}`, true],
    ["Page builder", () => `/midnight-mango${builderPath}`, true],
    ["Look", () => `/midnight-mango${sitePath}/look`, true],
    ["Media library", () => `/midnight-mango/artists/${undertonesId}/media`, true],
    ["Media library: upload", () => `/midnight-mango/artists/${undertonesId}/media?upload=1`, true],
    ["Billing", () => "/midnight-mango/billing", true],
    ["Change a Site's Plan", () => `/midnight-mango/billing/sites/${plusSiteId}/plan?plan=pro`, true],
    ["Search", () => "/midnight-mango/search?q=the", true],
    ["Get help", () => "/midnight-mango/help", true],
    ["Fans", () => `/midnight-mango/artists/${undertonesId}/fans`, true],
    ["Fan", () => `/midnight-mango${fanPath}`, true],
    ["Delete Fan", () => `/midnight-mango${fanPath}/delete`, true],
    ["Enquiry", () => `/midnight-mango${enquiryPath}`, true],
    ["Import: match columns", () => `/midnight-mango${importPath}`, true],
    ["Presale codes", () => `/midnight-mango/artists/${undertonesId}/presale-codes`, true],
    ["Fan stories", () => `/midnight-mango/artists/${undertonesId}/fan-stories`, true],
    ["Add a presale code", () => `/midnight-mango/artists/${undertonesId}/presale-codes/new`, true],
    ["Media item", () => `/midnight-mango${mediaItemPath}`, true],
    ["Delete media", () => `/midnight-mango${mediaItemPath}/delete`, true],
    ["News", () => `/midnight-mango/artists/${undertonesId}/news`, true],
    ["Write a News post", () => `/midnight-mango/artists/${undertonesId}/news/new`, true],
    ["News post", () => `/midnight-mango${newsPostPath}`, true],
    ["Delete News post", () => `/midnight-mango${newsPostPath}/delete`, true],
    ["Gigs", () => `/midnight-mango/artists/${undertonesId}/gigs`, true],
    ["Gig", () => `/midnight-mango${gigPath}`, true],
    ["Release", () => `/midnight-mango${releasePath}`, true],
    ["Photo gallery", () => `/midnight-mango${galleryPath}`, true],
  ])("shows a visible focus outline on every control of %s, by keyboard alone", async (_, path, needsSignIn) => {
    const page = await (needsSignIn ? signedIn : signedOut).newPage();
    await page.goto(admin(path()));
    const seen = new Set<string>();
    for (let i = 0; i < 60; i++) {
      await page.keyboard.press("Tab");
      const focused = await page.evaluate(() => {
        const el = document.activeElement as HTMLElement | null;
        if (!el || el === document.body) return null;
        const style = getComputedStyle(el);
        return {
          name: `${el.tagName} ${el.getAttribute("name") ?? el.textContent?.trim().slice(0, 40)}`,
          outline: style.outlineStyle !== "none" && parseFloat(style.outlineWidth) >= 2,
        };
      });
      if (!focused || seen.has(focused.name)) break; // wrapped round to the start
      seen.add(focused.name);
      expect(focused.outline, `${focused.name} has no visible focus outline`).toBe(true);
    }
    expect(seen.size).toBeGreaterThan(1);
    await page.close();
  });

  it("loads no admin (Tailwind) CSS on a Site Page", async () => {
    const page = await signedOut.newPage();
    await page.goto(`${baseUrl.protocol}//undertones.${platformDomain}${port}/`);
    const css = await page.evaluate(() =>
      [...document.styleSheets]
        // Only our own stylesheets: the font service's can't be read, and isn't ours.
        .filter((sheet) => !sheet.href || new URL(sheet.href).origin === location.origin)
        .flatMap((sheet) => [...sheet.cssRules].map((rule) => rule.cssText))
        .join("\n"),
    );
    expect(css).not.toContain("--tw-");
    expect(css).not.toContain("tailwindcss");
    await page.close();
  });

  it("reorders the Page builder's Components by keyboard alone, from More actions", async () => {
    const page = await signedIn.newPage();
    const added = await send(adminHost, `/midnight-mango${builderPath}/components`, { method: "POST", form: { type: "divider" }, cookie: ownerCookie });
    const dividerId = /#c-([0-9a-f-]{36})$/.exec(added.headers.location as string)![1];
    await page.goto(admin(`/midnight-mango${builderPath}`));
    const menu = page.getByRole("button", { name: "More actions: 1. Rich text" });
    await menu.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Tab"); // Move up is disabled for the first: focus goes to Move down.
    await expect.poll(() => page.locator(":focus").textContent()).toBe("Move down: 1. Rich text");
    await page.keyboard.press("Enter");
    await page.waitForURL(/component=/);
    await expect.poll(() => page.locator("main ol > li").nth(1).getAttribute("id")).toBe(`c-${componentId}`);
    await send(adminHost, `/midnight-mango${builderPath}/components/${dividerId}/remove`, { method: "POST", cookie: ownerCookie });
    await page.close();
  });

  it("shows the View as banner accessibly, in light and dark, and keeps focus clear of it (ADR 0013)", async () => {
    const db = getDb();
    const [mango] = await db.select().from(workspaces).where(eq(workspaces.slug, "midnight-mango"));
    const viewer = await addPlatformStaff(db, { email: `a11y-viewer-${Date.now().toString(36)}@bandcms.test`, name: "A11y Viewer", role: "owner" }, { script: "end-to-end test set-up" });
    const token = newToken();
    await db.insert(viewAsSessions).values({ workspaceId: mango.id, platformStaffId: viewer.id, tokenHash: hashToken(token), emergency: true, reason: "Accessibility check", expiresAt: new Date(Date.now() + 30 * 60_000) });
    try {
      for (const colorScheme of ["light", "dark"] as const) {
        const context = await browser.newContext({ colorScheme });
        await context.addCookies([{ name: VIEW_AS_COOKIE, value: token, domain: adminHost, path: "/midnight-mango" }]);
        const page = await context.newPage();
        for (const path of ["/midnight-mango", "/midnight-mango/help"]) expect(await violations(page, admin(path)), `${colorScheme} ${path}`).toEqual([]);
        await expect.poll(() => page.getByRole("region", { name: "View as" }).textContent()).toContain("read-only");
        await context.close();
      }
    } finally {
      await db.delete(viewAsSessions).where(eq(viewAsSessions.tokenHash, hashToken(token)));
    }
  });

  it("offers a skip link as the first thing keyboard users reach, with visible focus", async () => {
    const page = await signedIn.newPage();
    await page.goto(admin("/midnight-mango"));
    await page.keyboard.press("Tab");
    const focused = page.locator(":focus");
    await expect.poll(() => focused.textContent()).toBe("Skip to main content");
    expect(await focused.isVisible()).toBe(true);
    await page.keyboard.press("Enter");
    await expect.poll(() => page.url()).toMatch(/#main$/);
    await page.close();
  });
});
