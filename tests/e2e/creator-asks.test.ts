import sharp from "sharp";
import { beforeAll, describe, expect, it } from "vitest";
import { grantStepPack } from "@/ai/creator-purchase";
import { getDb } from "@/db/client";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";

/**
 * Creator asks (#300) against the real app, with the recorded stand-in model:
 * a refining step asks a question and for a photo ("ask me and ask for a
 * photo"), waits on the Look screen, and carries on once answered; a New Site
 * wizard whose brief says "ask for a photo" asks before its directions.
 */
let cookie = "";
let refine = "";
let look = "";

const post = (path: string, form: Record<string, string> = {}) => send(adminHost, path, { method: "POST", form, cookie });
const body = async (path: string) => (await send(adminHost, path, { cookie })).body;
const asksIn = (html: string) => [...html.matchAll(/action="([^"]+\/asks\/[0-9a-f-]{36})"/g)].map((m) => m[1]);

async function photoForm() {
  const bytes = await sharp({ create: { width: 64, height: 32, channels: 3, background: "#224466" } }).jpeg().toBuffer();
  const form = new FormData();
  form.set("do", "file");
  form.set("file", new File([new Uint8Array(bytes)], "banner.jpg", { type: "image/jpeg" }));
  return form;
}

describe("Creator asks", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await body("/midnight-mango");
    const artistId = /href="\/midnight-mango\/artists\/([0-9a-f-]{36})\/media"/.exec(home)![1];
    const subdomain = `zz-asks-${Date.now().toString(36)}`;
    await post(`/midnight-mango/artists/${artistId}/sites`, { name: `Zz Asks ${subdomain}`, subdomain });
    const sitePath = new RegExp(`href="(/midnight-mango/sites/[0-9a-f-]{36})"[^>]*>Pages<span class="sr-only"> of Zz Asks ${subdomain}<`).exec(await body(`/midnight-mango/artists/${artistId}`))![1];
    await grantStepPack(getDb(), sitePath.split("/").at(-1)!);
    refine = String((await post(`${sitePath}/design/refine`)).headers.location).replace(/^https?:\/\/[^/]+/, "");
    look = `${sitePath}/look`;
  });

  it("asks before changing anything, waits on the Look screen, and carries the step on once answered", async () => {
    const asked = await post(`${refine}/step`, { suggestion: "Redo the banner; ask me and ask for a photo" });
    expect(String(asked.headers.location)).toMatch(/\?asked=1#step-1$/);
    const screen = await body(`${refine}?asked=1`);
    expect(screen).toContain("Should the header feel calm or loud?");
    expect(screen).toContain("Skip, you choose");
    expect(await body(look)).toContain("Waiting on you");

    const [question, file] = asksIn(screen);
    const refused = await post(question, { do: "answer" });
    expect(await body(String(refused.headers.location))).toContain("Pick an answer or type one, or choose Skip, you choose.");
    expect(String((await post(question, { do: "answer", answer: "Loud" })).headers.location)).toMatch(/\?answered=1#step-1$/);

    const carried = await send(adminHost, file, { method: "POST", multipart: await photoForm(), cookie });
    expect(String(carried.headers.location)).toMatch(/\?step=1#step-1$/);
    const after = await body(`${refine}?step=1`);
    expect(after).toContain("You said: Loud");
    expect(after).toContain("You sent a photo.");
    expect(await body(look)).not.toContain("Waiting on you");
  });

  it("asks in the New Site wizard before its directions, then designs once answered", async () => {
    const home = await body("/midnight-mango");
    const artistId = /href="\/midnight-mango\/artists\/([0-9a-f-]{36})\/media"/.exec(home)![1];
    const started = await post("/midnight-mango/new-site/start", { artist: artistId, genre: "Punk" });
    const wizard = String(started.headers.location).replace(/\/photos$/, "").replace(/^https?:\/\/[^/]+/, "");
    await post(`${wizard}/purpose/save`, { purpose: "touring" });
    await send(adminHost, `${wizard}/features/save`, { form: { features: ["news", "gigs"] }, cookie });
    await post(`${wizard}/brief/save`, { brief: "Loud punk; ask for a photo if you need one." });
    await post(`${wizard}/check/save`);

    expect(String((await post(`${wizard}/directions/ask`)).headers.location)).toMatch(/\/directions#asks$/);
    const screen = await body(`${wizard}/directions`);
    expect(screen).toContain("Before it designs, the creator asks");
    expect(screen).not.toContain("Show me three directions");
    expect(await body("/midnight-mango/new-site")).toContain("Waiting on you");

    const [ask] = asksIn(screen);
    expect(String((await post(ask, { do: "skip" })).headers.location)).toMatch(/\?answered=all#asks$/);
    expect(await body(`${wizard}/directions?answered=all`)).toContain("Show me three directions");
    await post(`${wizard}/directions/ask`);
    expect(await body(`${wizard}/directions`)).toContain("Build this direction");
  });
});
