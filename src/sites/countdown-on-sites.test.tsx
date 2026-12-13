import { renderToStaticMarkup } from "react-dom/server";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { setSitePlan, whatStopsOnStandard } from "../billing/plan";
import type { ComponentContext } from "../components/definition";
import { loadPageData } from "../components/page-data";
import { PageView } from "../components/page-view";
import { addComponent, createPage, editablePage, publishPage, updateComponent } from "../page-builder/page-builder";
import { resolveSitePath } from "./resolve-path";

const db = useTestDb({ beforeEach, afterAll });
const now = new Date("2027-03-26T10:59:00Z");

async function visit(site: { id: string; artistId: string }, address: string) {
  const resolved = await resolveSitePath(db, site, address.split("/").filter(Boolean), now);
  if ("refused" in resolved || "redirect" in resolved) throw new Error(`No page at ${address}`);
  const { basePath, pageNumber, detail, detailPatterns } = resolved;
  const context: ComponentContext = { db, artistId: site.artistId, siteId: site.id, now, query: new URLSearchParams(), basePath, pageNumber, detail, detailPatterns };
  return renderToStaticMarkup(<PageView page={resolved.page} data={await loadPageData(resolved.page, context)} />);
}

describe("the Countdown on Sites", () => {
  it("shows only on Plus Sites, and is in the list of what stops on Standard", async () => {
    const workspace = await givenWorkspace(db);
    const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
    const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
    const site = { ...(await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" })), artistId: artist.id };
    const page = await createPage(db, owner, site.id, { title: "Launch", slug: "launch" });
    await addComponent(db, owner, page.id, "countdown");
    const [countdown] = (await editablePage(db, owner, page.id)).draft.components;
    const form = new FormData();
    for (const [name, value] of Object.entries({ date: "2027-03-28", time: "12:00", label: "Out in", units: "minutes", after: "message", afterMessage: "Out now" })) form.set(name, value);
    await updateComponent(db, owner, page.id, countdown.id, form);
    await publishPage(db, owner, page.id);

    expect(await visit(site, "/launch")).not.toContain("c-countdown");
    await setSitePlan(db, workspace.id, site.id, "plus", null);
    expect(await visit(site, "/launch")).toContain("2 days and 1 minute left");
    expect(await whatStopsOnStandard(db, site.id)).toContainEqual({ feature: "Countdown", stops: ["The Countdown on Launch (/launch)"] });
  });
});
