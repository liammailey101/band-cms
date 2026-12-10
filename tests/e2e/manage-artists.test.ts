import { readFile } from "node:fs/promises";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { get, platformDomain, send } from "./http";

/** A Workspace owner manages Artists and Sites against the real app on the seeded database. */
const adminHost = `admin.${platformDomain}`;
const ownerEmail = "owner@midnightmango.test";
const outboxDir = process.env.EMAIL_OUTBOX_DIR ?? ".outbox";
const run = Date.now().toString(36);

let cookie = "";

async function signIn() {
  await send(adminHost, "/midnight-mango/sign-in/send", { form: { email: ownerEmail } });
  const lines = (await readFile(path.join(outboxDir, "outbox.jsonl"), "utf8")).trim().split("\n");
  const mine = lines.map((l) => JSON.parse(l) as { to: string; link: string }).filter((m) => m.to === ownerEmail);
  const token = new URL(mine[mine.length - 1].link).searchParams.get("token")!;
  const confirm = await send(adminHost, "/midnight-mango/sign-in/confirm", { form: { token } });
  const setCookie = [confirm.headers["set-cookie"] ?? []].flat();
  return setCookie.find((c) => c.startsWith("bandcms_session="))!.split(";")[0];
}

function post(pathname: string, form: Record<string, string> = {}) {
  return send(adminHost, pathname, { method: "POST", form, cookie });
}

describe("Workspace owner adds Artists and Sites", () => {
  beforeAll(async () => {
    cookie = await signIn();
  });

  it("adds an Artist with two Sites, each live at its own address, then removes it", async () => {
    const created = await post("/midnight-mango/artists", { name: `E2E Artist ${run}` });
    expect(created.status).toBe(303);
    const artistPath = created.headers.location as string;
    expect(artistPath).toMatch(/^\/midnight-mango\/artists\/[0-9a-f-]{36}$/);

    for (const subdomain of [`e2e-${run}`, `e2e-${run}-tour`]) {
      const added = await post(`${artistPath}/sites`, { name: `Site ${subdomain}`, subdomain });
      expect(added.headers.location).toBe(artistPath);
      const home = await get(`${subdomain}.${platformDomain}`, "/");
      expect(home.status).toBe(200);
    }

    const renamed = await post(`${artistPath}/rename`, { name: `E2E Renamed ${run}` });
    expect(renamed.headers.location).toBe(artistPath);
    const page = await send(adminHost, artistPath, { cookie });
    expect(page.body).toContain(`E2E Renamed ${run}`);
    expect(page.body).toContain(`e2e-${run}-tour.${platformDomain}`);

    const taken = await post(`${artistPath}/sites`, { name: "Again", subdomain: `e2e-${run}` });
    expect(taken.headers.location).toBe(`${artistPath}?error=address-taken`);

    const removed = await post(`${artistPath}/remove/confirm`);
    expect(removed.headers.location).toBe("/midnight-mango");
    expect((await get(`e2e-${run}.${platformDomain}`, "/")).status).toBe(404);
  });

  it("refuses Artist changes from signed-out visitors and other sites", async () => {
    const signedOut = await send(adminHost, "/midnight-mango/artists", { form: { name: "Nope" } });
    expect(signedOut.headers.location).toBe("/midnight-mango/sign-in");

    const foreign = await send(adminHost, "/midnight-mango/artists", {
      form: { name: "Nope" },
      cookie,
      origin: "https://evil.example",
    });
    expect(foreign.status).toBe(403);
  });

  it("shows not-found for an Artist that is not in the Workspace", async () => {
    const res = await send(adminHost, "/midnight-mango/artists/00000000-0000-0000-0000-000000000000", { cookie });
    expect(res.status).toBe(404);
  });
});
