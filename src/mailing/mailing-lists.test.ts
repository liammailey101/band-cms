import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { analyticsActions, artistRoles, mailingLists, sites } from "../db/schema";
import { setLogSink } from "../observability/log";
import { chooseMailingList, connectMailingList, disconnectMailingList, liveMailingList, mailingListForStaff, signUpToMailingList } from "./mailing-lists";
import type { Fetch } from "./providers";

const db = useTestDb({ beforeEach, afterAll });
const MAILCHIMP_KEY = "0123456789abcdef0123456789abcdef-us21";
const KIT_KEY = "kit_live_abcdefghijklmnop";

type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };

/** A stand-in for the services: answers each request from `reply`, recording what was sent. */
function fakeService(reply: (call: Call) => { status: number; body?: unknown } | "network-error") {
  const calls: Call[] = [];
  const fetcher: Fetch = async (input, init) => {
    const call: Call = {
      url: String(input),
      method: init?.method ?? "GET",
      headers: Object.fromEntries(Object.entries((init?.headers ?? {}) as Record<string, string>).map(([k, v]) => [k.toLowerCase(), v])),
      body: init?.body ? JSON.parse(String(init.body)) : null,
    };
    calls.push(call);
    const answer = reply(call);
    if (answer === "network-error") throw new TypeError("fetch failed");
    return new Response(answer.body === undefined ? null : JSON.stringify(answer.body), { status: answer.status });
  };
  return { fetcher, calls };
}

function form(values: Record<string, string>) {
  const data = new FormData();
  for (const [name, value] of Object.entries(values)) data.set(name, value);
  return data;
}

async function given() {
  const workspace = await givenWorkspace(db);
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  const site = { id: "00000000-0000-0000-0000-000000000001", artistId: artist.id };
  return { workspace, owner, artist, site };
}

function captureLogs() {
  const lines: string[] = [];
  setLogSink((line) => lines.push(line));
  return { events: () => lines.map((line) => JSON.parse(line)), text: () => lines.join("\n"), stop: () => setLogSink(null) };
}

describe("connecting an Artist's Mailchimp account", () => {
  it("checks the API key with Mailchimp, keeps it encrypted, and lets Staff pick an audience", async () => {
    const { owner, artist, site } = await given();
    const service = fakeService(() => ({ status: 200, body: { lists: [{ id: "aud1", name: "Fans" }, { id: "aud2", name: "Press" }] } }));

    await expect(connectMailingList(db, owner, artist.id, form({ provider: "mailchimp", apiKey: "nope" }), { fetch: service.fetcher })).rejects.toMatchObject({
      code: "mailing-key-invalid",
      field: "apiKey",
    });
    expect(service.calls).toHaveLength(0);

    const lists = await connectMailingList(db, owner, artist.id, form({ provider: "mailchimp", apiKey: MAILCHIMP_KEY }), { fetch: service.fetcher });
    expect(lists).toEqual([{ id: "aud1", name: "Fans" }, { id: "aud2", name: "Press" }]);
    expect(service.calls[0].url).toBe("https://us21.api.mailchimp.com/3.0/lists?count=1000&fields=lists.id,lists.name");
    expect(service.calls[0].headers.authorization).toBe(`Basic ${Buffer.from(`bandcms:${MAILCHIMP_KEY}`).toString("base64")}`);
    const [stored] = await db.select().from(mailingLists);
    expect(stored.apiKeyEncrypted).not.toContain(MAILCHIMP_KEY);
    expect(await liveMailingList(db, artist.id)).toBeNull();

    await expect(chooseMailingList(db, owner, artist.id, "gone", { fetch: service.fetcher })).rejects.toMatchObject({ code: "mailing-list-not-found" });
    await chooseMailingList(db, owner, artist.id, "aud2", { fetch: service.fetcher });
    expect(await liveMailingList(db, artist.id)).toEqual({ provider: "mailchimp", listId: "aud2", listName: "Press" });
    expect((await mailingListForStaff(db, owner, artist.id, { fetch: service.fetcher })).connection).toEqual({ provider: "mailchimp", listId: "aud2", listName: "Press" });

    await disconnectMailingList(db, owner, artist.id);
    expect(await db.select().from(mailingLists)).toEqual([]);
    expect(await signUpToMailingList(db, site, "fan@example.com", { fetch: service.fetcher })).toBe("unavailable");
  });

  it("refuses a key Mailchimp turns down, and says so when Mailchimp doesn't answer", async () => {
    const { owner, artist } = await given();
    const refused = fakeService(() => ({ status: 401, body: { title: "API Key Invalid" } }));
    await expect(connectMailingList(db, owner, artist.id, form({ provider: "mailchimp", apiKey: MAILCHIMP_KEY }), { fetch: refused.fetcher })).rejects.toMatchObject({
      code: "mailing-key-invalid",
    });
    const down = fakeService(() => "network-error");
    await expect(connectMailingList(db, owner, artist.id, form({ provider: "mailchimp", apiKey: MAILCHIMP_KEY }), { fetch: down.fetcher })).rejects.toMatchObject({
      code: "mailing-service-unavailable",
    });
    expect(await db.select().from(mailingLists)).toEqual([]);
  });

  it("is for owners and Editors only", async () => {
    const { workspace, artist } = await given();
    const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
    await db.insert(artistRoles).values({ staffId: designer.id, artistId: artist.id, role: "designer" });
    await expect(connectMailingList(db, designer, artist.id, form({ provider: "kit", apiKey: KIT_KEY }))).rejects.toMatchObject({ code: "not-permitted" });
  });
});

describe("signing visitors up", () => {
  async function connected(provider: "mailchimp" | "kit", reply: Parameters<typeof fakeService>[0]) {
    const setup = await given();
    const lists = fakeService(() => ({ status: 200, body: provider === "mailchimp" ? { lists: [{ id: "aud1", name: "Fans" }] } : { forms: [{ id: 41, name: "Newsletter" }] } }));
    await connectMailingList(db, setup.owner, setup.artist.id, form({ provider, apiKey: provider === "mailchimp" ? MAILCHIMP_KEY : KIT_KEY }), { fetch: lists.fetcher });
    await chooseMailingList(db, setup.owner, setup.artist.id, provider === "mailchimp" ? "aud1" : "41", { fetch: lists.fetcher });
    return { ...setup, service: fakeService(reply) };
  }

  it("counts a sign-up the service took for Site analytics, on a Plus Site (#190)", async () => {
    const { artist, service } = await connected("kit", () => ({ status: 200, body: { subscription: { state: "inactive" } } }));
    const [site] = await db.insert(sites).values({ artistId: artist.id, name: "Plus", subdomain: "plus-site", plan: "plus" }).returning();
    expect(await signUpToMailingList(db, { id: site.id, artistId: artist.id }, "fan@example.com", { fetch: service.fetcher })).toBe("sent");
    expect(await signUpToMailingList(db, { id: site.id, artistId: artist.id }, "not an address", { fetch: service.fetcher })).toBe("invalid");
    expect((await db.select().from(analyticsActions)).map((row) => [row.action, row.count])).toEqual([["mailing-list-sign-up", 1]]);
  });

  it("adds the address to the Mailchimp audience as pending, so Mailchimp asks them to confirm", async () => {
    const { site, service } = await connected("mailchimp", () => ({ status: 200, body: { status: "pending" } }));
    const logs = captureLogs();
    try {
      expect(await signUpToMailingList(db, site, " Fan@Example.com ", { fetch: service.fetcher })).toBe("sent");
    } finally {
      logs.stop();
    }
    // The MD5 of the lower-cased address, as Mailchimp names members.
    expect(service.calls[0]).toMatchObject({
      method: "PUT",
      url: "https://us21.api.mailchimp.com/3.0/lists/aud1/members/b0215f672117e282a7b3bbcbb8157ba1",
      body: { email_address: "Fan@Example.com", status_if_new: "pending" },
    });
    expect(logs.events()).toContainEqual(expect.objectContaining({ event: "mailing_list.signed_up", provider: "mailchimp" }));
    expect(logs.text()).not.toMatch(/example\.com/i);
  });

  it("turns the service's errors into kind outcomes, and logs them without the address", async () => {
    const refused = await connected("mailchimp", () => ({ status: 400, body: { title: "Invalid Resource", detail: "fan@example.com looks fake or invalid, please enter a real email address." } }));
    const logs = captureLogs();
    try {
      expect(await signUpToMailingList(db, refused.site, "fan@example.com", { fetch: refused.service.fetcher })).toBe("refused");
      expect(await signUpToMailingList(db, refused.site, "not an address", { fetch: refused.service.fetcher })).toBe("invalid");
      const down = await connected("mailchimp", () => "network-error");
      expect(await signUpToMailingList(db, down.site, "fan@example.com", { fetch: down.service.fetcher })).toBe("unavailable");
      const broken = await connected("mailchimp", () => ({ status: 404, body: { title: "Resource Not Found" } }));
      expect(await signUpToMailingList(db, broken.site, "fan@example.com", { fetch: broken.service.fetcher })).toBe("unavailable");
    } finally {
      logs.stop();
    }
    expect(refused.service.calls).toHaveLength(1);
    const failures = logs.events().filter((event) => event.event === "mailing_list.signup_failed");
    expect(failures).toEqual([
      expect.objectContaining({ level: "info", reason: "refused", status: 400, detail: "Invalid Resource" }),
      expect.objectContaining({ level: "warn", reason: "unavailable", status: null, detail: "TypeError" }),
      expect.objectContaining({ level: "warn", reason: "unavailable", status: 404, detail: "Resource Not Found" }),
    ]);
    expect(logs.text()).not.toContain("fan@example.com");
  });

  it("tells someone who unsubscribed before that only the service can bring them back, and flags a list nobody can join", async () => {
    const left = await connected("mailchimp", () => ({ status: 200, body: { status: "unsubscribed" } }));
    expect(await signUpToMailingList(db, left.site, "fan@example.com", { fetch: left.service.fetcher })).toBe("unsubscribed");
    const compliance = await connected("mailchimp", () => ({ status: 400, body: { title: "Member In Compliance State", detail: "fan@example.com is already a list member in compliance state" } }));
    expect(await signUpToMailingList(db, compliance.site, "fan@example.com", { fetch: compliance.service.fetcher })).toBe("unsubscribed");
    const required = await connected("mailchimp", () => ({ status: 400, body: { title: "Invalid Resource", detail: "Your merge fields were invalid. FNAME: Please enter a value" } }));
    const logs = captureLogs();
    try {
      expect(await signUpToMailingList(db, required.site, "fan@example.com", { fetch: required.service.fetcher })).toBe("unavailable");
    } finally {
      logs.stop();
    }
    expect(logs.events()).toContainEqual(expect.objectContaining({ event: "mailing_list.signup_failed", level: "warn", reason: "unavailable", status: 400 }));
  });

  it("emails one address at most three times an hour, so nobody can flood someone's inbox", async () => {
    const { site, service } = await connected("mailchimp", () => ({ status: 200, body: { status: "pending" } }));
    const now = new Date("2026-12-10T12:00:00Z");
    for (let i = 0; i < 3; i++) expect(await signUpToMailingList(db, site, "Fan@example.com", { fetch: service.fetcher, now })).toBe("sent");
    expect(await signUpToMailingList(db, site, "fan@example.com", { fetch: service.fetcher, now })).toBe("limited");
    expect(service.calls).toHaveLength(3);
    expect(await signUpToMailingList(db, site, "other@example.com", { fetch: service.fetcher, now })).toBe("sent");
    expect(await signUpToMailingList(db, site, "fan@example.com", { fetch: service.fetcher, now: new Date("2026-12-10T13:01:00Z") })).toBe("sent");
  });

  it("creates the Kit subscriber, then adds them to the form", async () => {
    const { site, service } = await connected("kit", (call) => ({ status: call.url.endsWith("/v4/subscribers") ? 201 : 200, body: { subscriber: { id: 1 } } }));
    expect(await signUpToMailingList(db, site, "fan@example.com", { fetch: service.fetcher })).toBe("sent");
    expect(service.calls.map((call) => [call.method, call.url, call.headers["x-kit-api-key"]])).toEqual([
      ["POST", "https://api.kit.com/v4/subscribers", KIT_KEY],
      ["POST", "https://api.kit.com/v4/forms/41/subscribers", KIT_KEY],
    ]);
    // Inactive until they confirm through the form's double opt-in email.
    expect(service.calls[0].body).toEqual({ email_address: "fan@example.com", state: "inactive" });
    expect(service.calls[1].body).toEqual({ email_address: "fan@example.com" });

    const archived = await connected("kit", (call) => (call.url.includes("/forms/") ? { status: 422, body: { errors: ["Form is archived"] } } : { status: 201, body: {} }));
    expect(await signUpToMailingList(db, archived.site, "fan@example.com", { fetch: archived.service.fetcher })).toBe("unavailable");
  });
});
