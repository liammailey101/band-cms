import { beforeAll, describe, expect, it } from "vitest";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";

/**
 * Bandsintown gig sync against the real app. Bandsintown itself is stood in
 * for in the unit tests (src/content/bandsintown.test.ts); nothing here calls it.
 */
describe("Bandsintown gig sync", () => {
  let cookie = "";
  let screen = "";

  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const artistId = /\/midnight-mango\/artists\/([0-9a-f-]{36})/.exec(home.body)![1];
    screen = `/midnight-mango/artists/${artistId}/bandsintown`;
  });

  it("shows Staff how to connect, and refuses a connection with no artist name before calling Bandsintown", async () => {
    const page = await send(adminHost, screen, { cookie });
    expect(page.status).toBe(200);
    expect(page.body).toContain("Connect Bandsintown");
    const refused = await send(adminHost, `${screen}/connect`, { form: { bandsintownArtist: "", apiKey: "a-key" }, cookie });
    expect(refused.headers.location).toBe(`${screen}?error=bandsintown-artist-missing&field=bandsintownArtist`);
    const noKey = await send(adminHost, `${screen}/connect`, { form: { bandsintownArtist: "The Undertones", apiKey: "" }, cookie });
    expect(noKey.headers.location).toBe(`${screen}?error=bandsintown-key-invalid&field=apiKey`);
    expect((await send(adminHost, `${screen}/connect`, { form: { bandsintownArtist: "x", apiKey: "y" }, cookie, origin: "https://evil.example" })).status).toBe(403);
  });

  it("says so when Sync now is pressed with nothing connected", async () => {
    const synced = await send(adminHost, `${screen}/sync`, { method: "POST", cookie });
    expect(synced.headers.location).toBe(`${screen}?error=bandsintown-not-connected`);
  });

  it("hides the scheduled sync from anyone without the scheduler's secret", async () => {
    expect((await send(adminHost, "/_jobs/bandsintown-sync")).status).toBe(404);
    expect((await send(adminHost, "/_jobs/bandsintown-sync", { headers: { authorization: "Bearer wrong" } })).status).toBe(404);
  });
});
