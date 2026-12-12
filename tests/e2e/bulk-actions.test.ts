import { chromium, type Browser, type BrowserContext } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { baseUrl, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/**
 * Admin lists take actions on ticked rows: publish, unpublish or delete Content (the last two asked
 * first), delete media nothing uses, and download ticked Fans. Each item is done as if on its own,
 * and the list comes back as it was with what was done and what was refused.
 */
const run = Date.now().toString(36);
const port = baseUrl.port ? `:${baseUrl.port}` : "";
const admin = (path: string) => `${baseUrl.protocol}//${adminHost}${port}${path}`;
let browser: Browser;
let signedIn: BrowserContext;
let cookie = "";
let artistPath = "";
let gigsPath = "";

const gig = (venue: string) => ({
  slug: "",
  date: "2099-05-01",
  time: "20:00",
  venue,
  city: "Belfast",
  country: "UK",
  status: "on-sale",
  ticketUrl: "https://tickets.example.com",
  supportActs: "",
  setList: "",
  galleryUrl: "",
});

/** The ids of the list's rows, by the name each tick box is labelled with. */
function rowIds(body: string) {
  const boxes = body.match(/<input[^>]*name="ids"[^>]*>/g) ?? [];
  return Object.fromEntries(boxes.map((box) => [/aria-label="Select ([^"]+)"/.exec(box)?.[1], /value="([0-9a-f-]{36})"/.exec(box)?.[1]]));
}

beforeAll(async () => {
  browser = await chromium.launch({
    executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
    args: [`--host-resolver-rules=MAP *.${platformDomain} ${baseUrl.hostname}`],
  });
  cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
  const [name, value] = cookie.split("=");
  signedIn = await browser.newContext();
  await signedIn.addCookies([{ name, value, domain: adminHost, path: "/midnight-mango" }]);
  artistPath = (await send(adminHost, "/midnight-mango/artists", { method: "POST", form: { name: `Bulk ${run}` }, cookie })).headers.location as string;
  gigsPath = `${artistPath}/gigs`;
});

afterAll(async () => {
  if (artistPath) await send(adminHost, `${artistPath}/remove/confirm`, { method: "POST", cookie });
  await browser?.close();
});

async function givenGigs(...venues: string[]) {
  for (const venue of venues) await send(adminHost, `${gigsPath}/create`, { method: "POST", form: gig(venue), cookie });
  return rowIds((await send(adminHost, `${gigsPath}?q=${run}`, { cookie })).body);
}

describe("bulk actions on a Content list", () => {
  it("publishes ticked items, back to the list as it was with what was done and what was refused", async () => {
    const ids = await givenGigs(`Harp Bar ${run}`, `Ulster Hall ${run}`);
    const harp = ids[`Harp Bar ${run}, Belfast`];
    const ulster = ids[`Ulster Hall ${run}, Belfast`];
    await send(adminHost, `${gigsPath}/bulk`, { method: "POST", form: { action: "publish", ids: ulster, back: "" }, cookie });

    const done = await send(adminHost, `${gigsPath}/bulk`, { method: "POST", form: { action: "publish", ids: [harp, ulster], back: `q=${run}` }, cookie });

    expect(done.status).toBe(303);
    const back = new URL(done.headers.location as string, admin("/"));
    expect(back.pathname).toBe(gigsPath);
    expect(back.searchParams.get("q")).toBe(run);
    const list = await send(adminHost, `${back.pathname}${back.search}`, { cookie });
    expect(list.body).toContain("Published 1 Gig.");
    expect(list.body).toContain("Not published: 1 Gig.");
    expect(list.body).toContain(`Ulster Hall ${run}, Belfast: There are no unpublished changes to publish.`);
  });

  it("asks before deleting, and deletes only once confirmed", async () => {
    const ids = await givenGigs(`Limelight ${run}`);
    const limelight = ids[`Limelight ${run}, Belfast`];

    const asked = await send(adminHost, `${gigsPath}/bulk`, { method: "POST", form: { action: "delete", ids: limelight, back: `q=${run}` }, cookie });
    const confirm = await send(adminHost, asked.headers.location as string, { cookie });
    expect(confirm.body).toContain("Delete 1 Gig?");
    expect(confirm.body).toContain("This can&#x27;t be undone.");
    expect(rowIds(confirm.body)[`Limelight ${run}, Belfast`]).toBe(limelight);

    const deleted = await send(adminHost, `${gigsPath}/bulk`, { method: "POST", form: { action: "delete", ids: limelight, confirmed: "yes", back: `q=${run}` }, cookie });
    const list = await send(adminHost, deleted.headers.location as string, { cookie });
    expect(list.body).toContain("Deleted 1 Gig.");
    expect(rowIds(list.body)[`Limelight ${run}, Belfast`]).toBeUndefined();
  });

  it("refuses an empty choice, keeping the list's filters", async () => {
    const refused = await send(adminHost, `${gigsPath}/bulk`, { method: "POST", form: { action: "publish", back: `q=${run}` }, cookie });
    const back = new URL(refused.headers.location as string, admin("/"));
    expect(back.searchParams.get("q")).toBe(run);
    expect((await send(adminHost, `${back.pathname}${back.search}`, { cookie })).body).toContain("Tick at least one item first.");
  });

  it("ticks every row with Select all, announcing how many are selected", async () => {
    await givenGigs(`Empire ${run}`);
    const page = await signedIn.newPage();
    await page.goto(admin(`${gigsPath}?q=${run}`));
    const status = page.getByRole("status").filter({ hasText: "selected" });
    await expect.poll(() => status.textContent()).toBe("0 selected");
    await page.getByRole("checkbox", { name: "Select all on this page" }).check();
    const rows = await page.getByRole("checkbox", { name: /^Select (?!all)/ }).count();
    expect(rows).toBeGreaterThan(0);
    await expect.poll(() => status.textContent()).toBe(`${rows} selected`);
    await page.getByRole("checkbox", { name: `Select Empire ${run}, Belfast` }).uncheck();
    await expect.poll(() => status.textContent()).toBe(`${rows - 1} selected`);
    expect(await page.getByRole("checkbox", { name: "Select all on this page" }).evaluate((box: HTMLInputElement) => box.indeterminate)).toBe(true);
    await page.close();
  });
});

describe("bulk actions on media and Fans", () => {
  it("deletes only media that nothing uses", async () => {
    const mediaPath = `${artistPath}/media`;
    const multipart = new FormData();
    multipart.append("file", new File(["%PDF-1.4 bulk"], `spare-${run}.pdf`, { type: "application/pdf" }));
    await send(adminHost, `${mediaPath}/upload`, { method: "POST", multipart, cookie });
    const spare = rowIds((await send(adminHost, mediaPath, { cookie })).body)[`spare-${run}`];
    expect(spare).toBeDefined();

    const asked = await send(adminHost, `${mediaPath}/bulk`, { method: "POST", form: { action: "delete-unused", ids: spare, back: "" }, cookie });
    expect((await send(adminHost, asked.headers.location as string, { cookie })).body).toContain("Delete 1 item?");
    const deleted = await send(adminHost, `${mediaPath}/bulk`, { method: "POST", form: { action: "delete-unused", ids: spare, confirmed: "yes", back: "" }, cookie });
    expect((await send(adminHost, deleted.headers.location as string, { cookie })).body).toContain("Deleted 1 item.");
  });

  it("refuses to download ticked Fans when none are ticked", async () => {
    const refused = await send(adminHost, `${artistPath}/fans/export`, { method: "POST", form: { ticked: "yes" }, cookie });
    expect(refused.status).toBe(303);
    expect(refused.headers.location).toContain("error=bulk-nothing-chosen");
  });
});
