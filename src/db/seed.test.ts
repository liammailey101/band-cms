import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { loadPublishedPage } from "../sites/load-page";
import { resolveSiteByHost } from "../sites/resolve-site";
import { seed } from "./seed";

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
