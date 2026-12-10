import { beforeAll, describe, expect, it } from "vitest";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";

/**
 * Saved themes against the real app. That applying copies (later changes
 * never reach Sites) is shown in src/themes/saved-themes.test.ts.
 */
let cookie = "";
let themePath = "";
const name = `E2E theme ${Date.now().toString(36)}`;

function post(path: string, form: Record<string, string> = {}) {
  return send(adminHost, path, { method: "POST", form, cookie });
}

describe("Saved themes", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    themePath = /href="(\/midnight-mango\/sites\/[0-9a-f-]{36}\/theme)"/.exec(home.body)![1];
  });

  it("saves a Site's Theme to the Workspace, starts a Site from it, and deletes it", async () => {
    expect((await post(`${themePath}/saved`, { name })).headers.location).toBe(`${themePath}?saved-theme-saved=1`);
    const page = await send(adminHost, themePath, { cookie });
    expect(page.body).toContain(name);
    const id = new RegExp(`/saved/([0-9a-f-]{36})/apply`).exec(page.body.slice(page.body.indexOf(name)))![1];

    expect((await post(`${themePath}/saved`, { name })).headers.location).toBe(`${themePath}?error=saved-theme-name-taken&field=name#saved-themes`);
    expect((await post(`${themePath}/saved`, { name, replace: "on" })).headers.location).toBe(`${themePath}?saved-theme-replaced=1`);
    // The Site's Theme is already the same, so no new version is saved.
    expect((await post(`${themePath}/saved/${id}/apply`)).headers.location).toBe(`${themePath}?unchanged=1`);
    expect((await send(adminHost, `${themePath}/saved`, { form: { name: "x" }, cookie, origin: "https://evil.example" })).status).toBe(403);

    expect((await post(`${themePath}/saved/${id}/delete`)).headers.location).toBe(`${themePath}?saved-theme-deleted=1`);
    expect((await send(adminHost, themePath, { cookie })).body).not.toContain(name);
    expect((await post(`${themePath}/saved/${id}/apply`)).headers.location).toBe(`${themePath}?error=saved-theme-not-found#saved-themes`);
  });
});
