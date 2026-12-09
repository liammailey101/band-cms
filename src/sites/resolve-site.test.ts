import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenSite } from "../../tests/fixtures";
import { resolveSiteByHost } from "./resolve-site";

const db = useTestDb({ beforeEach, afterAll });
const platformDomain = "bandcms.test";

describe("resolveSiteByHost", () => {
  it("finds the Site whose free platform address matches the host", async () => {
    await givenSite(db, { subdomain: "undertones", name: "The Undertones" });

    const site = await resolveSiteByHost(db, "undertones.bandcms.test", platformDomain);

    expect(site?.name).toBe("The Undertones");
  });

  it("returns null for a subdomain no Site uses", async () => {
    await givenSite(db, { subdomain: "undertones" });

    expect(await resolveSiteByHost(db, "nobody.bandcms.test", platformDomain)).toBeNull();
  });

  it("returns null for a host outside the platform domain", async () => {
    await givenSite(db, { subdomain: "undertones" });

    expect(await resolveSiteByHost(db, "undertones.otherhost.io", platformDomain)).toBeNull();
    expect(await resolveSiteByHost(db, "undertonesxbandcms.test", platformDomain)).toBeNull();
    expect(await resolveSiteByHost(db, "bandcms.test", platformDomain)).toBeNull();
  });

  it("ignores the port and letter case of the host", async () => {
    await givenSite(db, { subdomain: "undertones", name: "The Undertones" });

    const site = await resolveSiteByHost(db, "Undertones.BandCMS.test:3000", platformDomain);

    expect(site?.name).toBe("The Undertones");
  });
});
