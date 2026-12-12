import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** Editors fill in the Artist profile, Line-up and press quotes; an EPK Page built from Components shows them on the Artist's Sites. */
const run = Date.now().toString(36);
const host = `epk-${run}.${platformDomain}`;
let cookie = "";
let artistPath = "";
let sitePath = "";

function post(path: string, form: Record<string, string | string[]> = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

describe("Artist profile, Line-up and EPK", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    artistPath = (await post("/midnight-mango/artists", { name: `EPK check ${run}` })).headers.location as string;
    await post(`${artistPath}/sites`, { name: `epk-${run}`, subdomain: `epk-${run}` });
    sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec((await send(adminHost, artistPath, { cookie })).body)![1];
  });

  afterAll(async () => {
    if (artistPath) await post(`${artistPath}/remove/confirm`);
  });

  it("saves the profile, orders the Line-up and lists press quotes on a published EPK Page", async () => {
    const bytes = await sharp({ create: { width: 60, height: 40, channels: 3, background: "#336633" } }).png().toBuffer();
    const upload = new FormData();
    upload.append("file", new File([new Uint8Array(bytes)], `press-${run}.png`, { type: "image/png" }));
    upload.append("tags", "press");
    await send(adminHost, `${artistPath}/media/upload`, { method: "POST", multipart: upload, cookie });
    const library = await send(adminHost, `${artistPath}/media?q=press-${run}`, { cookie });
    const itemPath = /href="(\/midnight-mango\/artists\/[0-9a-f-]{36}\/media\/[0-9a-f-]{36})"/.exec(library.body)![1];
    await post(`${itemPath}/save`, { title: "press", altText: "The band in a field", tags: "press" });
    const photo = itemPath.split("/").pop()!;

    const saved = await post(`${artistPath}/profile/save`, {
      shortBio: "Four friends from Derry.",
      longBio: "Formed in 1975.",
      genre: "Punk",
      logo: "",
      heroImages: [],
      socialLinks: "https://www.instagram.com/epk",
      supporterLinks: "",
      pressPhotos: [photo],
      techRider: "",
      bookingName: "Agent",
      bookingEmail: "agent@example.com",
      bookingPhone: "",
    });
    expect(saved.headers.location).toBe(`${artistPath}/profile?saved=1`);
    // A refused field is pointed at.
    const refusedEmail = await post(`${artistPath}/profile/save`, { bookingEmail: "nope" });
    expect(refusedEmail.headers.location).toBe(`${artistPath}/profile?error=booking-invalid&field=bookingEmail`);

    const first = (await post(`${artistPath}/lineup/create`, { name: "First Member", role: "Vocals", photo: "", bio: "", current: "on" })).headers.location as string;
    const second = (await post(`${artistPath}/lineup/create`, { name: "Second Member", role: "Bass", photo: "", bio: "", current: "on" })).headers.location as string;
    const firstId = /lineup\/([0-9a-f-]{36})/.exec(first)![1];
    const secondId = /lineup\/([0-9a-f-]{36})/.exec(second)![1];
    expect((await post(`${artistPath}/lineup/reorder`, { memberOrder: [secondId, firstId] })).headers.location).toBe(`${artistPath}/lineup?reordered=1`);
    expect((await post(`${artistPath}/lineup/reorder`, { memberOrder: [secondId] })).headers.location).toBe(`${artistPath}/lineup?error=member-order-invalid`);
    await post(`${artistPath}/press/create`, { outlet: "NME", quote: "Brilliant.", link: "https://nme.example/x", date: "1979-05-01" });

    const builder = (await post(`${sitePath}/pages`, { title: "EPK", slug: "epk" })).headers.location as string;
    for (const type of ["artist-bio", "lineup-grid", "press-quotes", "press-photos", "booking-contact"]) await post(`${builder}/components`, { type });
    expect((await post(`${builder}/publish`)).headers.location).toBe(`${builder}?published=1`);

    const epk = await get(host, "/epk");
    expect(epk.status).toBe(200);
    expect(epk.body).toContain("Formed in 1975.");
    expect(epk.body.indexOf("Second Member")).toBeLessThan(epk.body.indexOf("First Member"));
    expect(epk.body).toContain("Brilliant.");
    expect(epk.body).toContain('alt="The band in a field"');
    expect(epk.body).toContain('href="mailto:agent@example.com"');
  });
});
