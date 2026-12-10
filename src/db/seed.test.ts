import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { loadPublishedPage } from "../sites/load-page";
import { resolveSiteByHost } from "../sites/resolve-site";
import { eq } from "drizzle-orm";
import { staff, workspaces } from "./schema";
import { SEED_OWNER_EMAIL, seed } from "./seed";

const db = useTestDb({ beforeEach, afterAll });

describe("seed", () => {
  it("creates a Site whose home Page holds a Rich text Component", async () => {
    await seed(db);

    const site = await resolveSiteByHost(db, "undertones.bandcms.test", "bandcms.test");
    const home = site && (await loadPublishedPage(db, site.id, "/"));

    expect(site?.name).toBe("The Undertones");
    expect(home?.components[0]?.type).toBe("rich-text");
  });

  it("can be run again without failing or duplicating the Site", async () => {
    await seed(db);
    await seed(db);

    expect(await resolveSiteByHost(db, "undertones.bandcms.test", "bandcms.test")).not.toBeNull();
  });
});

describe("seed: Workspace owner", () => {
  it("gives the pilot Workspace an owner who can request a sign-in link", async () => {
    await seed(db);

    const [owner] = await db
      .select({ email: staff.email, slug: workspaces.slug, isOwner: staff.isOwner })
      .from(staff)
      .innerJoin(workspaces, eq(staff.workspaceId, workspaces.id));
    expect(owner).toEqual({ email: SEED_OWNER_EMAIL, slug: "midnight-mango", isOwner: true });
  });

  it("makes an existing seeded owner a Workspace owner", async () => {
    await seed(db);
    await db.update(staff).set({ isOwner: false });

    await seed(db);

    const [owner] = await db.select({ isOwner: staff.isOwner }).from(staff);
    expect(owner.isOwner).toBe(true);
  });

  it("adds the owner to a database seeded before Staff existed", async () => {
    await seed(db);
    await db.delete(staff);

    await seed(db);

    expect(await db.select().from(staff)).toHaveLength(1);
  });
});
