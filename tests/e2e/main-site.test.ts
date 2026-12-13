import { beforeAll, describe, expect, it } from "vitest";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** An owner sees and sets the Artist's Main Site, where its Social posts link. */
let cookie = "";
let sitePath = "";

describe("Main Site", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    sitePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36})\/theme"/.exec(home.body)![1];
  });

  it("is marked on the Artist's Sites, and the Site's screen says so", async () => {
    expect((await send(adminHost, "/midnight-mango", { cookie })).body).toContain("Main Site");
    expect((await send(adminHost, sitePath, { cookie })).body).toMatch(/This is .+&#x27;s Main Site\./);
  });

  it("can be set from the Site's screen", async () => {
    const set = await send(adminHost, `${sitePath}/main`, { method: "POST", form: {}, cookie });
    expect(set.headers.location).toBe(`${sitePath}?main=1`);
    expect((await send(adminHost, set.headers.location as string, { cookie })).body).toContain("is now");
  });
});
