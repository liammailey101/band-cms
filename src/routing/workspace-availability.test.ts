import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenSite } from "../../tests/fixtures";
import { workspaces } from "../db/schema";
import { blockableAdminChange, siteIsOffline, siteUnavailableResponse, workspaceIsOffline } from "./workspace-availability";

const db = useTestDb({ beforeEach, afterAll });

describe("what a Suspended Workspace can still do (#273)", () => {
  it("lets through reading, paying, getting help and exporting, and nothing else that changes the admin", () => {
    expect(blockableAdminChange("GET", "/mango/artists/a/news/1")).toBeNull();
    for (const path of ["/mango/sign-in/send", "/mango/sign-out", "/mango/billing/checkout", "/mango/help/send", "/mango/artists/a/export", "/mango/artists/a/fans/export", "/mango/artists/a/fans/f/delete/confirm", "/_stripe/webhook", "/%5Fjobs/billing-sync"]) {
      expect(blockableAdminChange("POST", path), path).toBeNull();
    }
    expect(blockableAdminChange("POST", "/mango/artists/a/news/1/publish")).toBe("mango");
    expect(blockableAdminChange("POST", "/mango/billing-hack")).toBe("mango");
    expect(blockableAdminChange("POST", "/mango/artists/a/export-all")).toBe("mango");
  });

  it("takes a Suspended Workspace's Sites offline with a plain 503", async () => {
    const site = await givenSite(db, { subdomain: "offline-check" });
    const [row] = await db.select({ workspaceId: workspaces.id, slug: workspaces.slug }).from(workspaces);
    expect(await siteIsOffline(db, "online-check.bandcms.localhost", "bandcms.localhost")).toBe(false);
    await db.update(workspaces).set({ suspendedAt: new Date(), suspendedFor: "by-hand" }).where(eq(workspaces.id, row.workspaceId));
    expect(await siteIsOffline(db, `${site.subdomain}.bandcms.localhost:3000`, "bandcms.localhost")).toBe(true);
    expect(await workspaceIsOffline(db, row.slug)).toBe(true);
    const response = siteUnavailableResponse();
    expect(response.status).toBe(503);
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
    const html = await response.text();
    expect(html).toContain("This site is temporarily unavailable");
    expect(html).not.toMatch(/pay|bill|suspend/i);
  });
});
