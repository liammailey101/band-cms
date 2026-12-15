import { eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenSite } from "../../tests/fixtures";
import { workspaces } from "../db/schema";
import { adminRequestIn, siteIsOffline, siteUnavailableResponse, workspaceState } from "./workspace-availability";

const db = useTestDb({ beforeEach, afterAll });

describe("what a Suspended Workspace can still do (#273)", () => {
  it("lets through reading, paying, getting help and exporting, and nothing else that changes the admin", () => {
    expect(adminRequestIn("GET", "/mango/artists/a/news/1")).toMatchObject({ slug: "mango", changes: false });
    for (const path of ["/mango/sign-in/send", "/mango/sign-out", "/mango/billing/checkout", "/mango/help/send", "/mango/artists/a/export", "/mango/artists/a/fans/export", "/mango/artists/a/fans/f/delete/confirm", "/mango/artists/a/pages/p/preview"]) {
      expect(adminRequestIn("POST", path), path).toMatchObject({ slug: "mango", changes: false });
    }
    expect(adminRequestIn("POST", "/_stripe/webhook")).toBeNull();
    expect(adminRequestIn("POST", "/%5Fjobs/billing-sync")).toBeNull();
    expect(adminRequestIn("POST", "/mango/artists/a/news/1/publish")).toMatchObject({ slug: "mango", changes: true });
    expect(adminRequestIn("POST", "/mango/sign-out")?.signsOut).toBe(true);
    expect(adminRequestIn("POST", "/mango/billing-hack")?.changes).toBe(true);
    expect(adminRequestIn("POST", "/mango/artists/a/export-all")?.changes).toBe(true);
    expect(adminRequestIn("POST", "/%E0/x")?.slug).toBe("%E0");
  });

  it("tells View as's way out and plain reads apart from every other request (ADR 0013)", () => {
    expect(adminRequestIn("POST", "/mango/view-as/exit")).toMatchObject({ reads: false, exitsViewAs: true });
    expect(adminRequestIn("POST", "/mango/billing/portal")).toMatchObject({ reads: false, exitsViewAs: false });
    expect(adminRequestIn("HEAD", "/mango/billing")).toMatchObject({ reads: true });
  });

  it("takes a Suspended Workspace's Sites offline with a plain 503", async () => {
    const site = await givenSite(db, { subdomain: "offline-check" });
    const [row] = await db.select({ workspaceId: workspaces.id, slug: workspaces.slug }).from(workspaces);
    expect(await siteIsOffline(db, "online-check.bandcms.localhost", "bandcms.localhost")).toBe(false);
    await db.update(workspaces).set({ suspendedAt: new Date(), suspendedFor: "by-hand" }).where(eq(workspaces.id, row.workspaceId));
    expect(await siteIsOffline(db, `${site.subdomain}.bandcms.localhost:3000`, "bandcms.localhost")).toBe(true);
    expect(await workspaceState(db, row.slug)).toBe("suspended");
    const response = siteUnavailableResponse();
    expect(response.status).toBe(503);
    expect(response.headers.get("x-robots-tag")).toBe("noindex");
    const html = await response.text();
    expect(html).toContain("This site is temporarily unavailable");
    expect(html).not.toMatch(/pay|bill|suspend/i);
  });
});
