import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { grantCreator, grantFreeCreators, grantStepPack } from "@/ai/creator-purchase";
import { eq } from "drizzle-orm";
import { getDb } from "@/db/client";
import { designDirections, workspaces } from "@/db/schema";
import { inBrowser } from "./browser";
import { baseUrl, send } from "./http";
import { adminHost, emailsTo, signInAs } from "./outbox";

/**
 * Design with AI against the real app, with the recorded stand-in model
 * (AI_DESIGN_MODEL=stand-in; CI sets it, so no key is needed). It works on a
 * new blank Site of its own, so building leaves the seeded Sites alone. What
 * the creator stores and checks is shown in src/ai/design-sessions.test.tsx.
 */
let cookie = "";
let sitePath = "";
let designPath = "";

const sessionOf = (location: string) => /\?session=([0-9a-f-]{36})/.exec(location)![1];
const previewLinks = (body: string) => [...body.matchAll(/<a[^>]*href="(https?:\/\/[^"]+\/_design\/[\w.~-]+)"/g)].map((m) => m[1].replace(/&amp;/g, "&"));

describe("Design with AI", () => {
  /**
   * A new blank Site of the seeded Artist, for its own Design sessions (each Site may start 5 briefs a day); its admin path.
   * The AI site creator is given on it (Stripe isn't set up here), unless `unpaid`.
   */
  async function newSite({ unpaid = false } = {}) {
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const artistId = /href="\/midnight-mango\/artists\/([0-9a-f-]{36})\/media"/.exec(home.body)![1];
    const subdomain = `zz-design-${Date.now().toString(36)}`;
    await send(adminHost, `/midnight-mango/artists/${artistId}/sites`, {
      method: "POST",
      form: { name: `Zz Design ${subdomain}`, subdomain, template: "blank" },
      cookie,
    });
    const artist = await send(adminHost, `/midnight-mango/artists/${artistId}`, { cookie });
    const path = new RegExp(`Zz Design ${subdomain}[\\s\\S]*?href="(/midnight-mango/sites/[0-9a-f-]{36})"`).exec(artist.body)![1];
    if (!unpaid) await grantCreator(getDb(), path.split("/").at(-1)!);
    return path;
  }

  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    sitePath = await newSite();
    designPath = `${sitePath}/design`;
  });

  it("offers three directions, previews each with sample content, mixes two and builds the Site's Pages as Drafts", async () => {
    expect(
      (
        await send(adminHost, `${designPath}/start`, {
          form: { brief: "" },
          cookie,
        })
      ).headers.location,
    ).toBe(`${designPath}?error=brief-missing&field=brief#brief`);

    const made = await send(adminHost, `${designPath}/start`, {
      form: {
        brief: "A loud punk band, black and white with one bright colour.",
      },
      cookie,
    });
    const sessionId = sessionOf(String(made.headers.location));
    const screen = await send(adminHost, String(made.headers.location), {
      cookie,
    });
    expect(screen.status).toBe(200);
    for (const n of [1, 2, 3]) expect(screen.body).toContain(`Direction ${n}:`);
    const links = previewLinks(screen.body);
    expect(links).toHaveLength(3);

    const preview = new URL(links[0]);
    const page = await send(preview.hostname, preview.pathname);
    expect(page.status).toBe(200);
    expect(page.body).toContain("Stand-in design: photocopied punk.");
    expect(page.body).toContain("noindex");
    expect((await send(preview.hostname, `${preview.pathname}x`)).status).toBe(404);

    const mixed = await send(adminHost, `${designPath}/${sessionId}/mix`, {
      form: { instruction: "Direction 1 with the type of direction 2." },
      cookie,
    });
    expect(mixed.headers.location).toBe(`${designPath}?session=${sessionId}&mixed=4#design-${sessionId}`);
    const afterMix = await send(adminHost, String(mixed.headers.location), {
      cookie,
    });
    expect(afterMix.body).toContain("Direction 4:");
    expect(afterMix.body).toContain("Asked for: Direction 1 with the type of direction 2.");

    const [firstId, secondId] = [...screen.body.matchAll(new RegExp(`${designPath}/${sessionId}/([0-9a-f-]{36})/build`, "g"))].map((m) => m[1]);
    const built = await send(adminHost, `${designPath}/${sessionId}/${firstId}/build`, { method: "POST", form: {}, cookie });
    expect(built.headers.location).toMatch(new RegExp(`^${designPath}\\?session=${sessionId}&built=${firstId}&made=\\d+&changed=\\d+&skipped=0&theme=new#`));
    expect((await send(adminHost, String(built.headers.location), { cookie })).body).toContain("The Theme has a new unpublished version.");

    // Building another direction would replace those Drafts, so it asks first.
    const asked = await send(adminHost, `${designPath}/${sessionId}/${secondId}/build`, { method: "POST", form: {}, cookie });
    expect(asked.headers.location).toBe(`${designPath}?session=${sessionId}&confirm=${secondId}#confirm-build`);
    expect((await send(adminHost, String(asked.headers.location), { cookie })).body).toMatch(/Replace unpublished changes on \d+ Pages\?/);
    const replaced = await send(adminHost, `${designPath}/${sessionId}/${secondId}/build`, { method: "POST", form: { replaceDrafts: "yes" }, cookie });
    expect(replaced.headers.location).toContain(`&built=${secondId}&`);

    // Refine the built Site in steps, with a picture, then go back.
    const refinePath = `${designPath}/${sessionId}`;
    expect((await send(adminHost, designPath + `?session=${sessionId}`, { cookie })).body).toContain(`href="${refinePath}"`);
    const form = new FormData();
    form.append("suggestion", "Make the header louder");
    form.append("pictures", new Blob([new Uint8Array([137, 80, 78, 71])], { type: "image/png" }), "poster.png");
    const stepped = await send(adminHost, `${refinePath}/step`, { method: "POST", multipart: form, cookie });
    expect(stepped.headers.location).toBe(`${refinePath}?step=1#step-1`);
    const refine = await send(adminHost, String(stepped.headers.location), { cookie });
    expect(refine.body).toContain("Make the header louder");
    expect(refine.body).toContain("Pictures: poster.png");
    expect(refine.body).toContain("1 of 300 steps used");
    const drafts = new URL(/<iframe[^>]*src="(https?:\/\/[^"]+\/_design\/[^"]+)"/.exec(refine.body)![1]);
    expect((await send(drafts.hostname, drafts.pathname)).body).toContain("Stand-in step 1: Make the header louder");
    const back = await send(adminHost, `${refinePath}/undo`, { method: "POST", form: { to: "0" }, cookie });
    expect(back.headers.location).toBe(`${refinePath}?undone=1&to=0#steps`);
    expect((await send(drafts.hostname, drafts.pathname)).body).not.toContain("Stand-in step 1");

    // Built as Drafts and an unpublished Theme version: nothing went live.
    expect((await send(preview.hostname, "/")).body).not.toContain("Stand-in design");
  }, 120_000);

  it("takes images with notes in the brief, keeping inspiration apart and putting ticked ones in the media library", async () => {
    const jpeg = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#cc2200" } }).jpeg().toBuffer();
    const form = new FormData();
    form.append("brief", "A loud punk band.");
    form.append("image1", new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }), "zz-poster.jpg");
    form.append("note1", "The torn-paper type");
    form.append("image2", new Blob([new Uint8Array(jpeg)], { type: "image/jpeg" }), "zz-band-photo.jpg");
    form.append("note2", "Our new band photo");
    form.append("use2", "yes");

    const made = await send(adminHost, `${designPath}/start`, { method: "POST", multipart: form, cookie });
    const screen = await send(adminHost, String(made.headers.location), { cookie });

    expect(screen.body).toContain("Image 1, zz-poster.jpg: The torn-paper type. ");
    expect(screen.body).toContain("Image 2, zz-band-photo.jpg: Our new band photo. ");
    expect(screen.body).toContain("In the media library; the AI may place it.");
    expect(screen.body).toContain("Inspiration only.");
  });

  it("screenshots reference sites, and asks for screenshots of one it couldn't open before offering directions", async () => {
    const form = new FormData();
    form.append("brief", "A quiet folk duo.");
    form.append("site1", "https://www.example.com/");
    form.append("sitenote1", "The calm gig list");
    form.append("site2", "https://blocked.example/");
    form.append("sitenote2", "The menu");

    const made = await send(adminHost, `${designPath}/start`, { method: "POST", multipart: form, cookie });
    const sessionId = /\?session=([0-9a-f-]{36})/.exec(String(made.headers.location))![1];
    const waiting = await send(adminHost, String(made.headers.location), { cookie });
    expect(waiting.body).toContain("Reference site 1, https://www.example.com/: The calm gig list. ");
    expect(waiting.body).toContain("Screenshotted by Band CMS.");
    expect(waiting.body).toContain("Band CMS couldn&#x27;t open blocked.example");
    expect(waiting.body).not.toMatch(new RegExp(`/design/${sessionId}/[0-9a-f-]{36}/build`));

    const none = await send(adminHost, `${designPath}/${sessionId}/reference`, { method: "POST", form: { number: "2", answer: "screenshots" }, cookie });
    expect(none.headers.location).toContain("error=reference-screenshots-missing&field=reference2");

    const png = await sharp({ create: { width: 64, height: 48, channels: 3, background: "#2244cc" } }).png().toBuffer();
    const shots = new FormData();
    shots.append("number", "2");
    shots.append("answer", "screenshots");
    shots.append("screenshots", new Blob([new Uint8Array(png)], { type: "image/png" }), "menu.png");
    const answered = await send(adminHost, `${designPath}/${sessionId}/reference`, { method: "POST", multipart: shots, cookie });
    const offered = await send(adminHost, String(answered.headers.location), { cookie });
    expect(offered.body).toContain("Your screenshots.");
    expect(new Set([...offered.body.matchAll(new RegExp(`/design/${sessionId}/([0-9a-f-]{36})/build`, "g"))].map((m) => m[1])).size).toBe(3);
  });

  it("aims a suggestion at a part clicked in the preview, or chosen by keyboard, at desktop and phone widths", async () => {
    const made = await send(adminHost, `${designPath}/start`, { form: { brief: "A loud punk band." }, cookie });
    const sessionId = sessionOf(String(made.headers.location));
    const screen = await send(adminHost, String(made.headers.location), { cookie });
    const directionId = new RegExp(`/design/${sessionId}/([0-9a-f-]{36})/build`).exec(screen.body)![1];
    await send(adminHost, `${designPath}/${sessionId}/${directionId}/build`, { method: "POST", form: { replaceDrafts: "yes" }, cookie });
    const refinePath = `${designPath}/${sessionId}`;
    const port = baseUrl.port ? `:${baseUrl.port}` : "";

    await inBrowser(cookie, async (page) => {
      await page.goto(`${baseUrl.protocol}//${adminHost}${port}${refinePath}`);
      const aim = page.getByLabel("Aim at a part (optional)");
      await expect.poll(() => aim.inputValue()).toBe("");
      const frame = page.frameLocator("#design-preview-frame");
      // Clicking a Component in the preview aims at it, and outlines it.
      const target = frame.locator("[data-bc-aim]").first();
      await target.click({ position: { x: 5, y: 5 } });
      await expect.poll(() => aim.inputValue()).not.toBe("");
      const clicked = await aim.inputValue();
      expect(await target.getAttribute("data-bc-aim")).toBe(clicked);
      await expect.poll(() => target.getAttribute("data-bc-aimed")).toBe("");
      expect(await page.getByRole("status").filter({ hasText: "Aimed at" }).count()).toBe(1);

      // Chosen by keyboard: the preview outlines that one instead; then cleared.
      const options = await aim.locator("option").evaluateAll((all) => all.map((o) => (o as HTMLOptionElement).value).filter(Boolean));
      const shown = await frame.locator("[data-bc-aim]").evaluateAll((all) => all.map((element) => element.getAttribute("data-bc-aim")));
      const other = options.find((id) => id !== clicked && shown.includes(id))!;
      await aim.focus();
      await aim.selectOption(other);
      await expect.poll(() => frame.locator(`[data-bc-aim="${other}"]`).getAttribute("data-bc-aimed")).toBe("");
      expect(await frame.locator("[data-bc-aimed]").count()).toBe(1);
      await page.getByRole("button", { name: "Clear aim" }).click();
      expect(await aim.inputValue()).toBe("");
      await expect.poll(() => frame.locator("[data-bc-aimed]").count()).toBe(0);

      // At phone width too.
      await page.getByRole("button", { name: "Phone", exact: true }).click();
      expect((await page.locator("#design-preview-frame").boundingBox())!.width).toBeLessThanOrEqual(392);
      await frame.locator("[data-bc-aim]").first().click({ position: { x: 5, y: 5 } });
      await expect.poll(() => aim.inputValue()).not.toBe("");

      // Sent with the suggestion, and listed with the step.
      await page.getByLabel("What should change?").fill("Make this full width");
      await page.getByRole("button", { name: "Send" }).click();
      await page.waitForURL(/\?step=1/);
      await expect.poll(() => page.getByText(/^Aimed at: /).count()).toBe(1);
    });
  }, 120_000);

  it("checks the Site for accessibility after every step, has the creator fix what fails, and won't publish what's left", async () => {
    const made = await send(adminHost, `${designPath}/start`, { form: { brief: "A loud punk band." }, cookie });
    const sessionId = sessionOf(String(made.headers.location));
    const screen = await send(adminHost, String(made.headers.location), { cookie });
    const directionId = new RegExp(`/design/${sessionId}/([0-9a-f-]{36})/build`).exec(screen.body)![1];
    await send(adminHost, `${designPath}/${sessionId}/${directionId}/build`, { method: "POST", form: { replaceDrafts: "yes" }, cookie });
    const refinePath = `${designPath}/${sessionId}`;
    const panel = async () => /<section id="design-check"[\s\S]*?<\/section>/.exec((await send(adminHost, refinePath, { cookie })).body)![0];
    // The built Site passes, checked in the server browser at both widths.
    expect(await panel()).toContain("Passed");

    // Faint text the creator fixes before the step shows.
    const step = (suggestion: string) => {
      const form = new FormData();
      form.append("suggestion", suggestion);
      return send(adminHost, `${refinePath}/step`, { method: "POST", multipart: form, cookie });
    };
    expect((await step("Low contrast greys")).headers.location).toBe(`${refinePath}?step=1#step-1`);
    expect(await panel()).toContain("Passed");
    const refine = await send(adminHost, refinePath, { cookie });
    const drafts = new URL(/<iframe[^>]*src="(https?:\/\/[^"]+\/_design\/[^"]+)"/.exec(refine.body)![1]);
    expect((await send(drafts.hostname, drafts.pathname.replace(/\/aim$/, ""))).body).not.toContain("#c8c8c8");

    // Faint text it can't fix: listed in plain words, and the Theme won't publish.
    expect((await step("Stubborn low contrast")).headers.location).toBe(`${refinePath}?step=2#step-2`);
    const failing = await panel();
    expect(failing).toContain("to fix");
    expect(failing).toContain("Home page (/), at desktop width: text doesn&#x27;t stand out enough from its background");
    expect(failing).toContain("Ask the creator to fix these");
    const themeScreen = await send(adminHost, `${sitePath}/theme`, { cookie });
    const version = /name="version" value="(\d+)"/.exec(themeScreen.body)![1];
    const published = await send(adminHost, `${sitePath}/theme/publish`, { method: "POST", form: { version }, cookie });
    expect(published.headers.location).toMatch(/\?error=design-check-failing&detail=/);

    // Going back to step 1 puts the passing look back, and checks it again.
    await send(adminHost, `${refinePath}/undo`, { method: "POST", form: { to: "1" }, cookie });
    expect(await panel()).toContain("Passed");
    expect((await send(adminHost, `${refinePath}/check`, { method: "POST", form: {}, cookie })).headers.location).toBe(`${refinePath}?checked=passed#design-check`);
  }, 240_000);

  it("starts News posts it writes as Drafts marked as written by AI, and saves profile text only once accepted", async () => {
    const designPath = `${await newSite()}/design`;
    const made = await send(adminHost, `${designPath}/start`, { form: { brief: "A loud punk band." }, cookie });
    const sessionId = sessionOf(String(made.headers.location));
    const screen = await send(adminHost, String(made.headers.location), { cookie });
    const directionId = new RegExp(`/design/${sessionId}/([0-9a-f-]{36})/build`).exec(screen.body)![1];
    await send(adminHost, `${designPath}/${sessionId}/${directionId}/build`, { method: "POST", form: { replaceDrafts: "yes" }, cookie });
    const refinePath = `${designPath}/${sessionId}`;
    const form = new FormData();
    const asked = `Write a news post and a punchier bio ${Date.now().toString(36)}`;
    form.append("suggestion", asked);
    expect((await send(adminHost, `${refinePath}/step`, { method: "POST", multipart: form, cookie })).headers.location).toBe(`${refinePath}?step=1#step-1`);

    const refine = (await send(adminHost, refinePath, { cookie })).body;
    const newsLink = /href="(\/midnight-mango\/artists\/[0-9a-f-]{36}\/news\/[0-9a-f-]{36})"/.exec(refine)![1];
    expect(refine).toContain(`Stand-in news: ${asked}`);
    expect(refine).toContain("Proposed Artist profile text");
    const post = (await send(adminHost, newsLink, { cookie })).body;
    expect(post).toContain("Written by AI");
    expect(post).toContain("Never published");
    const profilePath = newsLink.replace(/\/news\/.*$/, "/profile");
    expect((await send(adminHost, profilePath, { cookie })).body).not.toContain(`Stand-in bio: ${asked}`);

    const accepted = await send(adminHost, `${refinePath}/profile`, { method: "POST", form: { step: "1", answer: "accept" }, cookie });
    expect(accepted.headers.location).toBe(`${refinePath}?profile=accepted#step-1`);
    expect((await send(adminHost, profilePath, { cookie })).body).toContain(`Stand-in bio: ${asked}`);
    expect((await send(adminHost, `${refinePath}/profile`, { method: "POST", form: { step: "1", answer: "decline" }, cookie })).headers.location).toContain("error=profile-proposal-answered");
  }, 120_000);

  it("writes 2 briefs free, then needs an owner to pay before building; a Designer asks the owners by email (#215)", async () => {
    const unpaidPath = await newSite({ unpaid: true });
    const design = `${unpaidPath}/design`;
    const screen = await send(adminHost, design, { cookie });
    expect(screen.body).toContain("Paying for Design with AI");
    expect(screen.body).toContain("(2 left)");
    // Stripe isn't set up on this copy, so the owner can't pay here.
    expect(screen.body).toContain("Payments aren&#x27;t switched on yet");

    const first = await send(adminHost, `${design}/start`, { form: { brief: "A loud punk band." }, cookie });
    const sessionId = sessionOf(String(first.headers.location));
    await send(adminHost, `${design}/start`, { form: { brief: "A folk duo." }, cookie });
    expect((await send(adminHost, `${design}/start`, { form: { brief: "A third try." }, cookie })).headers.location).toBe(`${design}?error=design-free-briefs-used#brief`);
    expect((await send(adminHost, design, { cookie })).body).toContain("has used its 2 free Design briefs");

    // No Build button until it's paid for, and building straight away is refused.
    expect((await send(adminHost, String(first.headers.location), { cookie })).body).not.toMatch(new RegExp(`/design/${sessionId}/[0-9a-f-]{36}/build`));
    const [direction] = await getDb().select({ id: designDirections.id }).from(designDirections).where(eq(designDirections.sessionId, sessionId));
    const refused = await send(adminHost, `${design}/${sessionId}/${direction.id}/build`, { method: "POST", form: {}, cookie });
    expect(refused.headers.location).toBe(`${design}?session=${sessionId}&error=creator-not-bought`);

    // A Designer of the Artist asks; every owner is emailed a link to this screen, once an hour.
    const designerEmail = `designer-${Date.now().toString(36)}@example.com`;
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const artistId = /href="\/midnight-mango\/artists\/([0-9a-f-]{36})\/media"/.exec(home.body)![1];
    await send(adminHost, "/midnight-mango/staff/invite", { form: { email: designerEmail, name: "Dee Designer", [`role:${artistId}`]: "designer" }, cookie });
    const designerCookie = await signInAs("midnight-mango", designerEmail);
    const asDesigner = await send(adminHost, String(first.headers.location), { cookie: designerCookie });
    expect(asDesigner.body).toContain("Ask your owner to pay");
    expect(asDesigner.body).not.toContain("Pay £149");
    const before = (await emailsTo("owner@midnightmango.test")).filter((e) => e.kind === "ai-creator-ask").length;
    const asked = await send(adminHost, `${design}/ask`, { method: "POST", form: {}, cookie: designerCookie });
    expect(asked.headers.location).toMatch(new RegExp(`^${design}\\?asked=\\d+#creator$`));
    const sent = (await emailsTo("owner@midnightmango.test")).filter((e) => e.kind === "ai-creator-ask");
    expect(sent).toHaveLength(before + 1);
    expect(sent.at(-1)!.link).toContain(`${design}#creator`);
    expect((await send(adminHost, `${design}/ask`, { method: "POST", form: {}, cookie: designerCookie })).headers.location).toContain("error=creator-asked-recently");
    // Paying is for owners only.
    expect((await send(adminHost, `${design}/buy`, { method: "POST", form: {}, cookie: designerCookie })).status).not.toBe(303);
  }, 120_000);

  it("refines a Pro Site as it is with its 30 AI steps a month, without the creator (#216)", async () => {
    const proPath = await newSite({ unpaid: true });
    const siteId = proPath.split("/").at(-1)!;
    const design = `${proPath}/design`;
    expect((await send(adminHost, design, { cookie })).body).not.toContain("Refine the Site as it is");
    await send(adminHost, "/midnight-mango/billing/plan", { form: { site: siteId, plan: "pro" }, cookie });
    const screen = (await send(adminHost, design, { cookie })).body;
    expect(screen).toContain("0 of 30 AI steps used this month");
    const started = await send(adminHost, `${design}/refine`, { method: "POST", form: {}, cookie });
    const refinePath = String(started.headers.location);
    expect(refinePath).toMatch(new RegExp(`^${design}/[0-9a-f-]{36}$`));
    expect((await send(adminHost, refinePath, { cookie })).body).toContain("Refining the Site as it is");
    await send(adminHost, `${refinePath}/step`, { form: { suggestion: "Make the header louder" }, cookie });
    expect((await send(adminHost, refinePath, { cookie })).body).toContain("1 of 30 Pro steps used this month");
  }, 120_000);

  it("refines a Site on any Plan with a step pack's steps; a Designer asks the owners for one (#217)", async () => {
    const packPath = await newSite({ unpaid: true });
    const siteId = packPath.split("/").at(-1)!;
    const design = `${packPath}/design`;
    const screen = (await send(adminHost, design, { cookie })).body;
    expect(screen).toContain("25 more AI steps cost £10 plus VAT, on any Plan");
    expect(screen).not.toContain("Refine the Site as it is");

    const designerEmail = `pack-designer-${Date.now().toString(36)}@example.com`;
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const artistId = /href="\/midnight-mango\/artists\/([0-9a-f-]{36})\/media"/.exec(home.body)![1];
    await send(adminHost, "/midnight-mango/staff/invite", { form: { email: designerEmail, name: "Pat Designer", [`role:${artistId}`]: "designer" }, cookie });
    const designerCookie = await signInAs("midnight-mango", designerEmail);
    expect((await send(adminHost, design, { cookie: designerCookie })).body).toContain("Ask your owner for more steps");
    const asked = await send(adminHost, `${design}/ask`, { method: "POST", form: { buying: "steps" }, cookie: designerCookie });
    expect(asked.headers.location).toMatch(new RegExp(`^${design}\\?asked=\\d+#creator$`));
    expect((await emailsTo("owner@midnightmango.test")).filter((e) => e.kind === "ai-creator-ask").at(-1)).toMatchObject({ buying: "steps" });
    // Buying is for owners only.
    expect((await send(adminHost, `${design}/steps`, { method: "POST", form: {}, cookie: designerCookie })).status).not.toBe(303);

    // Stripe isn't set up here, so the pack is given.
    await grantStepPack(getDb(), siteId);
    expect((await send(adminHost, design, { cookie })).body).toContain("25 steps left in this Site&#x27;s packs");
    const started = await send(adminHost, `${design}/refine`, { method: "POST", form: {}, cookie });
    const refinePath = String(started.headers.location);
    await send(adminHost, `${refinePath}/step`, { form: { suggestion: "Make the header louder" }, cookie });
    expect((await send(adminHost, refinePath, { cookie })).body).toContain("24 steps left in step packs");
  }, 120_000);

  it("uses one of the Workspace's free builds on a Site instead of paying (#219)", async () => {
    const freePath = await newSite({ unpaid: true });
    const design = `${freePath}/design`;
    const [workspace] = await getDb().select({ id: workspaces.id }).from(workspaces).where(eq(workspaces.slug, "midnight-mango"));
    await grantFreeCreators(getDb(), workspace.id, 1);
    expect((await send(adminHost, design, { cookie })).body).toContain("Your Workspace has 1 free build of Design with AI left");
    const used = await send(adminHost, `${design}/buy`, { method: "POST", form: {}, cookie });
    expect(used.headers.location).toBe(`${design}?free=1#creator`);
    const screen = (await send(adminHost, String(used.headers.location), { cookie })).body;
    expect(screen).toContain("one of your Workspace&#x27;s free builds is used on this Site");
    expect(screen).toContain("Given free on this Site");
  }, 120_000);
});
