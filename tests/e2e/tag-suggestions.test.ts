import { execFile } from "node:child_process";
import { promisify } from "node:util";
import AxeBuilder from "@axe-core/playwright";
import { and, eq } from "drizzle-orm";
import { chromium } from "playwright";
import sharp from "sharp";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createDb } from "../../src/db/client";
import { staff, workspaces } from "../../src/db/schema";
import { uploadMedia } from "../../src/media/media";
import { mediaStorage } from "../../src/media/storage";
import { baseUrl, platformDomain, send } from "./http";
import { adminHost, signInAs } from "./outbox";

/** The one-off tagging of untagged media (#124): the job suggests, the Suggested tags screen applies. */
const run = Date.now().toString(36);
const subdomain = `suggest-${run}`;
let cookie = "";
let artistPath = "";
const added: Record<string, string> = {};
const db = createDb(process.env.DATABASE_URL!);

async function untagged(name: string, colour: string) {
  const bytes = await sharp({ create: { width: 64, height: 48, channels: 3, background: colour } }).png().toBuffer();
  const [workspace] = await db.select().from(workspaces).where(eq(workspaces.slug, "midnight-mango"));
  const [owner] = await db.select().from(staff).where(and(eq(staff.workspaceId, workspace.id), eq(staff.isOwner, true))).limit(1);
  // As a program adds it (the migration): no tags.
  const item = await uploadMedia(db, owner, artistPath.split("/").pop()!, new File([new Uint8Array(bytes)], name, { type: "image/png" }), { storage: mediaStorage() });
  added[name] = item.id;
}

beforeAll(async () => {
  cookie = await signInAs("midnight-mango", "owner@midnightmango.test");
  artistPath = (await send(adminHost, "/midnight-mango/artists", { method: "POST", form: { name: `Suggest ${run}` }, cookie })).headers.location as string;
  await send(adminHost, `${artistPath}/sites`, { method: "POST", form: { name: subdomain, subdomain }, cookie });
  await untagged(`first-${run}.png`, "#992222");
  await untagged(`second-${run}.png`, "#229922");
  // The job itself, as run by hand: tags from usage only (nothing uses these, so "archive").
  await promisify(execFile)("npx", ["tsx", "scripts/suggest-media-tags.ts", "--site", subdomain], { env: process.env });
});

afterAll(async () => {
  if (artistPath) await send(adminHost, `${artistPath}/remove/confirm`, { method: "POST", cookie });
  await db.$client.end();
});

describe("suggested tags", () => {
  it("lists suggestions grouped by tag, saves nothing until applied, then tags the ticked items", async () => {
    const screen = `${artistPath}/media/tags/suggestions`;
    const before = await send(adminHost, screen, { cookie });
    expect(before.body).toContain("archive (2)");
    expect((await send(adminHost, `${artistPath}/media?tagged=none`, { cookie })).body).toContain(`first-${run}`);

    const first = added[`first-${run}.png`];
    const second = added[`second-${run}.png`];
    const applied = await send(adminHost, `${screen}/apply`, {
      method: "POST",
      form: { ids: [first], [`tags:${first}`]: "archive", [`group:${first}`]: "archive", "add:archive": "Live, 1979", [`tags:${second}`]: "archive", [`group:${second}`]: "archive" },
      cookie,
    });
    expect(applied.headers.location).toMatch(/suggestions\?applied=1$/);
    const tagged = await send(adminHost, `${artistPath}/media?tag=1979`, { cookie });
    expect(tagged.body).toContain(`first-${run}`);
    expect(tagged.body).not.toContain(`second-${run}`);
    const after = await send(adminHost, screen, { cookie });
    expect(after.body).toContain("archive (1)");
    expect(after.body).not.toContain(`tags:${first}`);

    const refused = await send(adminHost, `${screen}/apply`, { method: "POST", form: { ids: [second], [`tags:${second}`]: "" }, cookie });
    expect(refused.headers.location).toContain(`error=tags-missing`);
    expect(refused.headers.location).toContain(`detail=${second}`);
  });

  it("meets WCAG 2.2 AA, with a refused item", async () => {
    const browser = await chromium.launch({
      executablePath: process.env.PLAYWRIGHT_CHROMIUM_PATH || undefined,
      args: [`--host-resolver-rules=MAP *.${platformDomain} ${baseUrl.hostname}`],
    });
    try {
      const context = await browser.newContext();
      const [name, value] = cookie.split("=");
      await context.addCookies([{ name, value, domain: adminHost, path: "/midnight-mango" }]);
      const page = await context.newPage();
      const second = added[`second-${run}.png`];
      await page.goto(`${baseUrl.protocol}//${adminHost}${baseUrl.port ? `:${baseUrl.port}` : ""}${artistPath}/media/tags/suggestions?error=tags-missing&field=tags&detail=${second}`);
      await page.waitForLoadState("networkidle");
      const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"]).analyze();
      expect(axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`)).toEqual([]);
      expect(await page.evaluate(() => document.activeElement?.id)).toBe(`tags-${second}`);
    } finally {
      await browser.close();
    }
  });
});
