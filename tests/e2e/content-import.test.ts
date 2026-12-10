import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** A spreadsheet import against the real app: upload, match columns, check rows, import, and see the Gigs on the Site. */
const run = Date.now().toString(36);
let cookie = "";
let screen = "";

function upload(contentType: string, name: string, bytes: Buffer, type = "text/csv") {
  const form = new FormData();
  form.set("contentType", contentType);
  form.set("file", new File([new Uint8Array(bytes)], name, { type }));
  return send(adminHost, `${screen}/upload`, { multipart: form, cookie });
}

describe("importing Content from a spreadsheet", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const artistId = /\/midnight-mango\/artists\/([0-9a-f-]{36})/.exec(home.body)![1];
    screen = `/midnight-mango/artists/${artistId}/import`;
  });

  it("uploads a CSV of Gigs, guesses the columns, lists rows that would fail, then publishes the rest", async () => {
    expect((await send(adminHost, screen, { cookie })).body).toContain("Upload and match columns");
    const csv = `Gig date,Venue,Town,Slug\n02/03/1979,Import Hall ${run},Belfast,import-${run}\nnot a date,The Pound,Belfast,\n`;
    const uploaded = await upload("gig", "gigs.csv", Buffer.from(csv));
    const step = uploaded.headers.location as string;
    expect(step).toMatch(new RegExp(`^${screen}/[0-9a-f-]{36}$`));

    const matching = await send(adminHost, step, { cookie });
    expect(matching.body).toContain("Import Gigs: match columns");
    // The guesses are already chosen: Gig date → Date, Town → City.
    expect(matching.body).toMatch(/<select[^>]*name="column-date"[^>]*>[\s\S]*?<option[^>]*value="0" selected="">Gig date<\/option>/);
    expect(matching.body).toMatch(/<select[^>]*name="column-city"[^>]*>[\s\S]*?<option[^>]*value="2" selected="">Town<\/option>/);

    const refused = await send(adminHost, `${step}/columns`, { form: { "column-date": "0", "column-venue": "" }, cookie });
    expect(refused.headers.location).toBe(`${step}?error=import-match-required&field=column-venue`);
    const chosen = await send(adminHost, `${step}/columns`, { form: { "column-date": "0", "column-venue": "1", "column-city": "2", "column-slug": "3", publish: "publish" }, cookie });
    expect(chosen.headers.location).toBe(`${step}/check`);

    const check = await send(adminHost, `${step}/check`, { cookie });
    expect(check.body).toContain("1 of 2 rows are ready to import and publish.");
    expect(check.body).toMatch(/Row 2:<\/span> Date: /);

    expect((await send(adminHost, `${step}/run`, { method: "POST", cookie })).headers.location).toBe(step);
    const done = await send(adminHost, step, { cookie });
    expect(done.body).toContain("1 of 2 rows added as Gigs, 1 published.");
    expect((await send(adminHost, `${step}/run`, { method: "POST", cookie })).headers.location).toBe(`${step}/check?error=import-already-run`);

    const gigs = await send(adminHost, `${screen.replace(/\/import$/, "/gigs")}?venue=${encodeURIComponent(`Import Hall ${run}`)}`, { cookie });
    expect(gigs.body).toContain(`Import Hall ${run}, Belfast`);
  });

  it("reads Excel workbooks, and refuses files it can't read", async () => {
    const bytes = readFileSync(path.join(__dirname, "../files/gigs.xlsx"));
    const uploaded = await upload("gig", "gigs.xlsx", bytes, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet");
    const check = await send(adminHost, `${uploaded.headers.location}/check`, { cookie });
    expect(check.status).toBe(200);
    expect(check.body).toContain("1979-03-02");
    expect((await upload("gig", "notes.pdf", Buffer.from("%PDF"))).headers.location).toBe(`${screen}?error=import-file-unreadable&field=file`);
    expect((await upload("fans", "gigs.csv", Buffer.from("a,b\n1,2"))).headers.location).toBe(`${screen}?error=import-type-invalid&field=contentType`);
  });
});
