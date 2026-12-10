import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** Editors add Gigs; the Artist's Sites list them, archive them and show each through the gig Detail layout. */
const run = Date.now().toString(36);
const host = `gigs-${run}.${platformDomain}`;
let cookie = "";
let artistPath = "";
let sitePath = "";

function post(path: string, form: Record<string, string> = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

const gig = (input: Record<string, string>) => ({
  slug: "",
  date: "2099-05-01",
  time: "20:00",
  venue: "Ulster Hall",
  city: "Belfast",
  country: "UK",
  status: "on-sale",
  ticketUrl: "https://tickets.example/ulster",
  supportActs: "Rudi",
  setList: "Jimmy Jimmy\nTeenage Kicks",
  galleryUrl: "",
  ...input,
});

async function addAndPublish(input: Record<string, string>) {
  const created = await post(`${artistPath}/gigs/create`, gig(input));
  const editor = (created.headers.location as string).split("?")[0];
  const published = await post(`${editor}/publish`, gig(input));
  expect(published.headers.location).toBe(`${editor}?published=1`);
  return editor;
}

async function publishPageWith(slug: string, type: string, settings: Record<string, string>) {
  const builder = (await post(`${sitePath}/pages`, { title: slug, slug })).headers.location as string;
  await post(`${builder}/components`, { type });
  const componentId = /id="c-([0-9a-f-]{36})"/.exec((await send(adminHost, builder, { cookie })).body)![1];
  await post(`${builder}/components/${componentId}`, settings);
  expect((await post(`${builder}/publish`)).headers.location).toBe(`${builder}?published=1`);
}

describe("gigs", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    artistPath = (await post("/midnight-mango/artists", { name: `Gig check ${run}` })).headers.location as string;
    await post(`${artistPath}/sites`, { name: `gigs-${run}`, subdomain: `gigs-${run}` });
    sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})"/.exec((await send(adminHost, artistPath, { cookie })).body)![1];
  });

  afterAll(async () => {
    if (artistPath) await post(`${artistPath}/remove/confirm`);
  });

  it("lists upcoming Gigs with tickets, archives past ones with filters, and shows each with its set list", async () => {
    await addAndPublish({});
    await addAndPublish({ date: "1979-12-10", venue: "Harp Bar", ticketUrl: "", status: "sold-out" });
    await addAndPublish({ date: "1980-03-01", venue: "Rainbow", city: "London" });

    await publishPageWith("gigs", "gig-upcoming", { heading: "Upcoming", limit: "10", showSupport: "on" });
    await publishPageWith("archive", "gig-archive", { heading: "Archive", pageSize: "5", showFilters: "on" });
    const layout = (await post(`${sitePath}/detail-layouts`, { contentType: "gig" })).headers.location as string;
    expect((await post(`${layout}/publish`)).headers.location).toBe(`${layout}?published=1`);

    const upcoming = await get(host, "/gigs");
    expect(upcoming.body).toContain('href="/gigs/2099-05-01-ulster-hall"');
    expect(upcoming.body).toContain('href="https://tickets.example/ulster"');
    expect(upcoming.body).not.toContain("Harp Bar");

    const archive = await get(host, "/archive?year=1979");
    expect(archive.body).toContain("Harp Bar");
    expect(archive.body).not.toContain("Rainbow");
    expect((await get(host, "/archive?venue=rain")).body).toContain("Rainbow");

    const shown = await get(host, "/gigs/1979-12-10-harp-bar");
    expect(shown.status).toBe(200);
    expect(shown.body).toContain("<h1>Harp Bar</h1>");
    expect(shown.body).toContain("<ol><li>Jimmy Jimmy</li><li>Teenage Kicks</li></ol>");
    expect(shown.body).toContain("Sold out");
  });

  it("refuses a Gig without a venue, pointing at the field", async () => {
    const refused = await post(`${artistPath}/gigs/create`, gig({ venue: "" }));
    expect(refused.headers.location).toBe(`${artistPath}/gigs/new?error=gig-venue-missing&field=venue`);
  });
});
