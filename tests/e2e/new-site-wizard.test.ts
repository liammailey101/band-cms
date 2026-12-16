import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** The New Site wizard (#292): answers saved step by step, nothing made until a build. */
let cookie = "";
let undertonesId = "";
const path = (location: unknown) => String(location).replace(/^https?:\/\/[^/]+/, "");

describe("New Site wizard", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const staff = await send(adminHost, "/midnight-mango/staff/new", { cookie });
    undertonesId = /for="role:([0-9a-f-]{36})"[^>]*>The Undertones</.exec(staff.body)![1];
  });

  it("is in the sidebar and walks through every step to Check your answers", async () => {
    const home = await send(adminHost, "/midnight-mango", { cookie });
    expect(home.body).toContain('href="/midnight-mango/new-site"');

    const started = await send(adminHost, "/midnight-mango/new-site/start", { form: { artist: "new", newArtistName: "Zz Wizard Band", genre: "Surf rock" }, cookie });
    expect(started.status).toBe(303);
    const wizard = path(started.headers.location).replace(/\/photos$/, "");
    expect(path(started.headers.location)).toMatch(/\/new-site\/[0-9a-f-]{36}\/photos$/);

    const photos = new FormData();
    const jpeg = await sharp({ create: { width: 30, height: 20, channels: 3, background: "#123456" } }).jpeg().toBuffer();
    photos.append("photos", new File([new Uint8Array(jpeg)], "band.jpg", { type: "image/jpeg" }));
    expect(path((await send(adminHost, `${wizard}/photos/save`, { method: "POST", multipart: photos, cookie })).headers.location)).toBe(`${wizard}/purpose`);
    const photoPage = await send(adminHost, `${wizard}/photos`, { cookie });
    expect(photoPage.body).toContain("<title>Step 2 of 10: Photos for the Site");
    const photoSrc = /src="(\/midnight-mango\/new-site\/[^"]+\/photos\/[0-9a-f-]{36})"/.exec(photoPage.body)![1];
    expect((await send(adminHost, photoSrc, { cookie })).headers["content-type"]).toBe("image/jpeg");
    expect((await send(adminHost, photoSrc, {})).status).toBe(404);

    expect(path((await send(adminHost, `${wizard}/purpose/save`, { form: { purpose: "touring" }, cookie })).headers.location)).toBe(`${wizard}/features`);
    const features = await send(adminHost, `${wizard}/features`, { cookie });
    expect(features.body).toMatch(/<input[^>]*checked=""[^>]*value="gigs"/);
    expect(features.body).toContain("Needs Plus");

    const plus = await send(adminHost, `${wizard}/features/save`, { form: { features: ["gigs", "audio-player"] }, cookie });
    expect(path(plus.headers.location)).toContain("error=wizard-feature-needs-plus");
    expect(path((await send(adminHost, `${wizard}/features/save`, { form: { features: ["gigs", "news"] }, cookie })).headers.location)).toBe(`${wizard}/brief`);
    expect(path((await send(adminHost, `${wizard}/brief/save`, { form: { brief: "Sunny and loud." }, cookie })).headers.location)).toBe(`${wizard}/images`);

    // Design questions (#294): asked from the answers so far, with "you choose" always there.
    expect((await send(adminHost, `${wizard}/questions`, { cookie })).body).toContain("Get my design questions");
    expect(path((await send(adminHost, `${wizard}/questions/ask`, { method: "POST", cookie })).headers.location)).toBe(`${wizard}/questions`);
    const questions = await send(adminHost, `${wizard}/questions`, { cookie });
    expect(questions.body).toContain("Your brief already covers: how loud.");
    expect(questions.body).toContain("Should the Site be light or dark?");
    expect(questions.body.match(/Not sure, you choose/g)?.length).toBeGreaterThanOrEqual(4);
    expect(path((await send(adminHost, `${wizard}/questions/save`, { form: { "light-dark": "1" }, cookie })).headers.location)).toBe(`${wizard}/check`);

    const check = await send(adminHost, `${wizard}/check`, { cookie });
    expect(check.body).toContain("Should the Site be light or dark? Dark: pale words on a dark background");
    expect(check.body).toContain("Zz Wizard Band (new): Surf rock");
    expect(check.body).toContain("Touring");
    expect(check.body).toContain("News, Gigs");
    expect(path((await send(adminHost, `${wizard}/check/save`, { method: "POST", cookie })).headers.location)).toBe(`${wizard}/directions`);

    // Design directions (#295): three on wireframes, each previewed on the preview host with every Page openable.
    expect((await send(adminHost, `${wizard}/directions`, { cookie })).body).toContain("Show me three directions");
    expect(path((await send(adminHost, `${wizard}/directions/ask`, { method: "POST", cookie })).headers.location)).toBe(`${wizard}/directions`);
    const directions = await send(adminHost, `${wizard}/directions`, { cookie });
    expect(directions.body).toContain("Direction 1: Stand-in");
    expect(directions.body).toContain("Direction 3: ");
    expect(directions.body).toContain("Show me three more directions");
    const homePreview = /src="(https?:\/\/preview\.[^"/]+(\/_wizard\/[^"]+))"/.exec(directions.body)!;
    const previewHost = new URL(homePreview[1].replaceAll("&amp;", "&")).host;
    const previewed = await send(previewHost, homePreview[2].replaceAll("&amp;", "&"));
    expect(previewed.status).toBe(200);
    expect(previewed.body).toContain("Zz Wizard Band");
    expect(previewed.body).toContain("Nothing here is saved to a Site");
    const photoPath = /src="(\/_wizard-photo\/[^"]+)"/.exec(previewed.body)![1];
    expect((await send(previewHost, photoPath)).headers["content-type"]).toBe("image/jpeg");
    // The menu's links stay in the preview.
    const gigsPath = new RegExp(`href="(${homePreview[2].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}/gigs)"`).exec(previewed.body.replaceAll("&amp;", "&"))![1];
    expect((await send(previewHost, gigsPath)).body).toContain("<h1");
    expect((await send(previewHost, `${homePreview[2]}x`)).status).toBe(404);

    // Mix, and swap a Site wireframe: both count against the same three.
    expect(path((await send(adminHost, `${wizard}/directions/mix`, { form: { instruction: "" }, cookie })).headers.location)).toContain("error=wizard-mix-missing");
    await send(adminHost, `${wizard}/directions/mix`, { form: { instruction: "the colours of 2 with the type of 1" }, cookie });
    const directionId = /\/directions\/([0-9a-f-]{36})\/swap/.exec((await send(adminHost, `${wizard}/directions`, { cookie })).body)![1];
    await send(adminHost, `${wizard}/directions/${directionId}/swap`, { form: { siteWireframe: "side-nav" }, cookie });
    const after = await send(adminHost, `${wizard}/directions`, { cookie });
    expect(after.body).toContain("Asked for: the colours of 2 with the type of 1");
    expect(after.body).toContain("1 of 3 mixes and Site wireframe swaps left");

    // Nothing was made: no Artist by that name yet.
    expect((await send(adminHost, "/midnight-mango/staff", { cookie })).body).not.toContain("Zz Wizard Band");

    const list = await send(adminHost, "/midnight-mango/new-site", { cookie });
    expect(list.body).toContain("New Site for Zz Wizard Band");
    expect((await send(adminHost, `${wizard}/delete`, { cookie })).body).toContain("Delete the New Site for");
    expect(path((await send(adminHost, `${wizard}/delete/confirm`, { method: "POST", cookie })).headers.location)).toBe("/midnight-mango/new-site?deleted=1");
    expect((await send(adminHost, `${wizard}/check`, { cookie })).status).toBe(404);
  });

  it("builds a direction into a new Site after showing the owner the price (#296)", async () => {
    const started = await send(adminHost, "/midnight-mango/new-site/start", { form: { artist: "new", newArtistName: "Zz Built Band", genre: "Punk" }, cookie });
    const wizard = path(started.headers.location).replace(/\/photos$/, "");
    await send(adminHost, `${wizard}/purpose/save`, { form: { purpose: "touring" }, cookie });
    await send(adminHost, `${wizard}/features/save`, { form: { features: ["gigs", "news"] }, cookie });
    await send(adminHost, `${wizard}/check/save`, { method: "POST", cookie });
    await send(adminHost, `${wizard}/directions/ask`, { method: "POST", cookie });
    const buildPath = /href="([^"]+\/directions\/[0-9a-f-]{36}\/build)"/.exec((await send(adminHost, `${wizard}/directions`, { cookie })).body)![1];

    const screen = await send(adminHost, buildPath, { cookie });
    expect(screen.body).toContain("What it costs");
    expect(screen.body).toMatch(/your bill goes from £[\d,.]+ to £[\d,.]+ a (month|year)/);
    expect(screen.body).toContain('value="zz-built-band"');

    const subdomain = `zz-built-${Date.now()}`;
    const built = await send(adminHost, `${buildPath}/start`, { form: { name: "Main site", subdomain }, cookie });
    expect(built.status).toBe(303);
    const refine = path(built.headers.location);
    expect(refine).toMatch(/\/sites\/[0-9a-f-]{36}\/design\/[0-9a-f-]{36}\?built=new$/);
    const refineScreen = (await send(adminHost, refine, { cookie })).body;
    expect(refineScreen).toContain("Built: the new Site&#x27;s Pages are Drafts");
    // Its first design is free, with free steps to refine it (#297).
    expect(refineScreen).toContain("20 free steps left");
    await send(adminHost, `${refine.replace(/\?.*$/, "")}/step`, { form: { suggestion: "Make the header louder" }, cookie });
    expect((await send(adminHost, refine.replace(/\?.*$/, ""), { cookie })).body).toContain("19 free steps left");
    // The wizard is gone; the Artist is made.
    expect((await send(adminHost, `${wizard}/check`, { cookie })).status).toBe(404);
    expect((await send(adminHost, "/midnight-mango/staff", { cookie })).body).toContain("Zz Built Band");
  });

  it("takes images and sites the Designer likes, with notes and tags, and one own site to match", async () => {
    const started = await send(adminHost, "/midnight-mango/new-site/start", { form: { artist: undertonesId }, cookie });
    const wizard = path(started.headers.location).replace(/\/photos$/, "");

    const image = new FormData();
    const jpeg = await sharp({ create: { width: 30, height: 20, channels: 3, background: "#aa2211" } }).jpeg().toBuffer();
    image.append("image", new File([new Uint8Array(jpeg)], "poster.jpg", { type: "image/jpeg" }));
    image.append("note", "The torn paper");
    image.append("tags", "colours");
    image.append("tags", "mood");
    expect(path((await send(adminHost, `${wizard}/images/save`, { method: "POST", multipart: image, cookie })).headers.location)).toBe(`${wizard}/images?added=1`);
    const images = await send(adminHost, `${wizard}/images`, { cookie });
    expect(images.body).toContain("Take: Colours, Mood");
    const imageSrc = /src="(\/midnight-mango\/new-site\/[^"]+\/images\/[0-9a-f-]{36})"/.exec(images.body)![1];
    expect((await send(adminHost, imageSrc, { cookie })).headers["content-type"]).toBe("image/jpeg");
    expect((await send(adminHost, imageSrc, {})).status).toBe(404);

    const site = (fields: Record<string, string>) => {
      const form = new FormData();
      for (const [key, value] of Object.entries(fields)) form.append(key, value);
      return send(adminHost, `${wizard}/links/save`, { method: "POST", multipart: form, cookie });
    };
    // Unconfirmed: refused, back to the form saying why.
    expect(path((await site({ url: "https://theundertones.com", ownSite: "yes" })).headers.location)).toContain("error=wizard-own-site-unconfirmed");
    expect(path((await site({ url: "https://theundertones.com", ownSite: "yes", ownSiteConfirmed: "yes", tags: "layout" })).headers.location)).toBe(`${wizard}/links?added=1`);
    expect(path((await site({ url: "https://blocked.example.org" })).headers.location)).toBe(`${wizard}/links?waiting=1`);
    const links = await send(adminHost, `${wizard}/links`, { cookie });
    expect(links.body).toContain("Our own site: match its look");
    expect(links.body).toContain("Carry on without it");
    const waitingId = /\/links\/([0-9a-f-]{36})\/leave-out/.exec(links.body)![1];
    await send(adminHost, `${wizard}/links/${waitingId}/leave-out`, { method: "POST", cookie });

    expect((await send(adminHost, `${wizard}/questions`, { cookie })).body).toContain("There are no design questions to answer.");
    const check = await send(adminHost, `${wizard}/check`, { cookie });
    expect(check.body).toContain("None: the new Site matches your own site");
    expect(check.body).toContain("poster.jpg: The torn paper: take colours, mood");
    expect(check.body).toContain("(our own site: match its look)");
    expect(check.body).toContain("(left out)");
    await send(adminHost, `${wizard}/delete/confirm`, { method: "POST", cookie });
  });

  it("sends a Designer back to a required step they skipped", async () => {
    const started = await send(adminHost, "/midnight-mango/new-site/start", { form: { artist: undertonesId }, cookie });
    const wizard = path(started.headers.location).replace(/\/photos$/, "");
    const confirm = await send(adminHost, `${wizard}/check/save`, { method: "POST", cookie });
    expect(path(confirm.headers.location)).toBe(`${wizard}/purpose?error=wizard-step-missing&field=purpose`);
    await send(adminHost, `${wizard}/delete/confirm`, { method: "POST", cookie });
  });
});
