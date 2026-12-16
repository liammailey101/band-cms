import { and, eq } from "drizzle-orm";
import { beforeAll, describe, expect, it } from "vitest";
import { grantStepPack } from "@/ai/creator-purchase";
import { getDb } from "@/db/client";
import { designSteps, pages } from "@/db/schema";
import { send } from "./http";
import { adminHost, signInAs } from "./outbox";

/**
 * Try another layout (#299) against the real app: on a new Site built from
 * the default wireframes, the News Page switches to another layout for free,
 * undoes it, and Match the look takes one AI step (the recorded stand-in).
 */
let cookie = "";
let builder = "";

const post = (path: string, form: Record<string, string> = {}) => send(adminHost, path, { method: "POST", form, cookie });

describe("Try another layout", () => {
  beforeAll(async () => {
    cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
    const home = await send(adminHost, "/midnight-mango", { cookie });
    const artistId = /href="\/midnight-mango\/artists\/([0-9a-f-]{36})\/media"/.exec(home.body)![1];
    const subdomain = `zz-layout-${Date.now().toString(36)}`;
    await post(`/midnight-mango/artists/${artistId}/sites`, { name: `Zz Layout ${subdomain}`, subdomain });
    const artist = await send(adminHost, `/midnight-mango/artists/${artistId}`, { cookie });
    const siteId = new RegExp(`href="/midnight-mango/sites/([0-9a-f-]{36})"[^>]*>Pages<span class="sr-only"> of Zz Layout ${subdomain}<`).exec(artist.body)![1];
    const [news] = await getDb().select({ id: pages.id }).from(pages).where(and(eq(pages.siteId, siteId), eq(pages.path, "/news")));
    await grantStepPack(getDb(), siteId);
    builder = `/midnight-mango/pages/${news.id}`;
  });

  it("offers the other News layouts in the Page settings", async () => {
    const screen = (await send(adminHost, `${builder}?tab=page`, { cookie })).body;
    expect(screen).toContain("Try another layout");
    expect(screen).toMatch(/This Page uses the <span[^>]*>Card grid<\/span> Page wireframe/);
    expect(screen).toContain('value="news-text-index"');
    expect(screen).not.toContain('value="news-card-grid"');
  });

  it("refuses to try nothing, then swaps for free and undoes", async () => {
    const refused = await post(`${builder}/layouts/try`, {});
    expect(refused.status).toBe(303);
    expect((await send(adminHost, String(refused.headers.location), { cookie })).body).toContain("Choose a Page wireframe to try.");

    const swapped = await post(`${builder}/layouts/try`, { wireframe: "news-text-index" });
    const after = (await send(adminHost, String(swapped.headers.location), { cookie })).body;
    expect(after).toContain("Page wireframe changed in the Draft.");
    expect(after).toMatch(/<span[^>]*>Text index<\/span> Page wireframe/);
    expect(after).toContain("Undo: back to Card grid");
    expect(after).toContain("Match the look");

    const undone = await post(`${builder}/layouts/undo`);
    const back = (await send(adminHost, String(undone.headers.location), { cookie })).body;
    expect(back).toContain("Previous Page wireframe put back in the Draft.");
    expect(back).toMatch(/<span[^>]*>Card grid<\/span> Page wireframe/);
    expect(back).not.toContain("Undo: back to");
  });

  it("matches the look in one AI step, shown on the Refine with AI screen", async () => {
    await post(`${builder}/layouts/try`, { wireframe: "news-feature-grid" });
    const matched = await post(`${builder}/layouts/match`);
    const location = String(matched.headers.location);
    expect(location).toMatch(/\/sites\/[0-9a-f-]{36}\/design\/[0-9a-f-]{36}\?step=1#step-1$/);
    const sessionId = /\/design\/([0-9a-f-]{36})/.exec(location)![1];
    const steps = await getDb().select().from(designSteps).where(eq(designSteps.sessionId, sessionId));
    expect(steps).toHaveLength(1);
    expect(steps[0].suggestion).toContain('"Feature + grid" layout');
  });
});
