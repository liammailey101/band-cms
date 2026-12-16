import { describe, expect, it } from "vitest";
import { internalPath, isPreviewHost } from "./route-request";

const platformDomain = "bandcms.test";

describe("internalPath", () => {
  it("sends the admin host to the admin screens", () => {
    expect(internalPath("admin.bandcms.test", "/midnight-mango", platformDomain)).toBe(
      "/admin/midnight-mango",
    );
    expect(internalPath("admin.bandcms.test", "/midnight-mango/sign-in", platformDomain)).toBe(
      "/admin/midnight-mango/sign-in",
    );
  });

  it("ignores the port and letter case of the admin host", () => {
    expect(internalPath("Admin.BandCMS.test:3000", "/midnight-mango", platformDomain)).toBe(
      "/admin/midnight-mango",
    );
  });

  it("sends every other host to the Sites, whatever the path", () => {
    expect(internalPath("undertones.bandcms.test", "/", platformDomain)).toBe("/site/");
    expect(internalPath("undertones.bandcms.test", "/gigs/2024", platformDomain)).toBe(
      "/site/gigs/2024",
    );
    expect(internalPath("theundertones.com", "/", platformDomain)).toBe("/site/");
  });

  it("keeps a Site's /admin path on the Site, away from the admin screens", () => {
    expect(internalPath("undertones.bandcms.test", "/admin/midnight-mango", platformDomain)).toBe(
      "/site/admin/midnight-mango",
    );
  });

  it("sends the Platform admin's host to the Platform admin, and keeps each admin's paths to itself", () => {
    expect(internalPath("platform.bandcms.test", "/", platformDomain)).toBe("/platform/");
    expect(internalPath("Platform.BandCMS.test:3000", "/sign-in", platformDomain)).toBe("/platform/sign-in");
    expect(internalPath("platform.bandcms.test", "/midnight-mango", platformDomain)).toBe("/platform/midnight-mango");
    expect(internalPath("admin.bandcms.test", "/sign-in", platformDomain)).toBe("/admin/sign-in");
    expect(internalPath("platform.bandcms.test.evil.io", "/", platformDomain)).toBe("/site/");
  });

  it("does not treat a look-alike host as the admin host", () => {
    expect(internalPath("admin.bandcms.test.evil.io", "/x", platformDomain)).toBe("/site/x");
    expect(internalPath("xadmin.bandcms.test", "/x", platformDomain)).toBe("/site/x");
  });
});

describe("the New Site wizard's preview host (#295)", () => {
  it("is a Site host with no Site, known by its own label", () => {
    expect(internalPath("preview.bandcms.test", "/_wizard/abc", platformDomain)).toBe("/site/_wizard/abc");
    expect(isPreviewHost("Preview.BandCMS.test:3000", platformDomain)).toBe(true);
    expect(isPreviewHost("undertones.bandcms.test", platformDomain)).toBe(false);
    expect(isPreviewHost("preview.example.com", platformDomain)).toBe(false);
  });
});
