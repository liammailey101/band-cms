import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenSite } from "../../tests/fixtures";
import { loadPublishedPage } from "./load-page";

const db = useTestDb({ beforeEach, afterAll });

describe("loadPublishedPage", () => {
  it("returns the Site's published Page at a path with its Components in order", async () => {
    const site = await givenSite(db, {
      subdomain: "undertones",
      pages: [
        {
          path: "/",
          title: "Home",
          components: [
            { type: "rich-text", props: { blocks: [{ type: "paragraph", text: "First" }] } },
            { type: "rich-text", props: { blocks: [{ type: "paragraph", text: "Second" }] } },
          ],
        },
      ],
    });

    const page = await loadPublishedPage(db, site.id, "/");

    expect(page?.title).toBe("Home");
    expect(page?.components).toEqual([
      { id: expect.any(String), type: "rich-text", props: { blocks: [{ type: "paragraph", text: "First" }] }, parent: null, slot: 0 },
      { id: expect.any(String), type: "rich-text", props: { blocks: [{ type: "paragraph", text: "Second" }] }, parent: null, slot: 0 },
    ]);
  });

  it("returns null for a Page that is not published", async () => {
    const site = await givenSite(db, {
      subdomain: "undertones",
      pages: [{ path: "/secret", title: "Secret", published: false }],
    });

    expect(await loadPublishedPage(db, site.id, "/secret")).toBeNull();
  });

  it("never returns another Site's Page", async () => {
    await givenSite(db, {
      subdomain: "other-band",
      pages: [{ path: "/about", title: "Other band's about" }],
    });
    const site = await givenSite(db, { subdomain: "undertones" });

    expect(await loadPublishedPage(db, site.id, "/about")).toBeNull();
  });
});
