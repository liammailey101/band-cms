import { and, eq } from "drizzle-orm";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { setStaffRoles } from "../admin/staff";
import { componentRegistry } from "../components/registry";
import { designDirections, designSteps } from "../db/schema";
import { siteDrafts } from "../page-builder/page-builder";
import { refineMessage } from "./design-instructions";
import { buildFromDirection, startDesignSession } from "./design-sessions";
import { designStepsFor, takeDesignStep } from "./design-steps";
import { standInDesignModel } from "./stand-in-design-model";
import { grantCreator } from "./creator-purchase";

const db = useTestDb({ beforeEach, afterAll });

async function built() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  const site = await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" });
  // The AI site creator is paid for on this Site (#215: src/ai/creator-purchase.test.ts covers paying).
  await grantCreator(db, site.id);
  const sessionId = await startDesignSession(db, designer, site.id, { brief: "punk" }, standInDesignModel());
  const [direction] = await db.select().from(designDirections).where(and(eq(designDirections.sessionId, sessionId), eq(designDirections.number, 1)));
  await buildFromDirection(db, designer, site.id, sessionId, direction.id, { replaceDrafts: true });
  const home = (await siteDrafts(db, site.id)).find((p) => p.path === "/")!;
  // A Component with more than one published class, so a part can be pointed at.
  const component = home.draft.components.find((c) => (componentRegistry.get(c.type)?.classNames.length ?? 0) > 1)!;
  return { designer, site, sessionId, component, definition: componentRegistry.get(component.type)! };
}

describe("aiming a suggestion at a part of a Page", () => {
  it("sends the Component, where it is, its class names and the part pointed at, and lists the aim with the step", async () => {
    const { designer, site, sessionId, component, definition } = await built();
    const part = /\.(c-[a-z0-9_-]+)/.exec(definition.classNames[1].selector)![1];
    const model = standInDesignModel();

    await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "make it full width", pictures: [], aim: { componentId: component.id, part } }, model);

    const sent = model.requests.steps[0];
    expect(sent.aim).toMatchObject({ path: "/", componentId: component.id, type: component.type, name: definition.name, part: `.${part}` });
    expect(sent.aim!.classNames).toContain(`.${part}`);
    expect(refineMessage(sent)).toContain(`They aimed it at one part of the Site: the ${definition.name} Component, id ${component.id}, on Page /, pointing at .${part} within it.`);
    const { steps } = await designStepsFor(db, designer, site.id, sessionId);
    expect(steps[0].aim).toEqual({ componentId: component.id, name: definition.name, path: "/", part: `.${part}` });
  });

  it("drops a part that isn't one of the Component's published classes, and sends nothing extra when not aimed", async () => {
    const { designer, site, sessionId, component } = await built();
    const model = standInDesignModel();
    await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "louder", pictures: [], aim: { componentId: component.id, part: "bc-skip-link" } }, model);
    await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "quieter", pictures: [] }, model);
    expect(model.requests.steps[0].aim?.part).toBeNull();
    expect(model.requests.steps[1].aim).toBeNull();
    expect(refineMessage(model.requests.steps[1])).not.toContain("aimed it");
  });

  it("refuses an aim at a Component no longer on the Site, starting no step", async () => {
    const { designer, site, sessionId } = await built();
    await expect(
      takeDesignStep(db, designer, site.id, sessionId, { suggestion: "louder", pictures: [], aim: { componentId: "00000000-0000-4000-8000-000000000000" } }, standInDesignModel()),
    ).rejects.toMatchObject({ code: "aim-not-found", field: "aim" });
    expect(await db.select().from(designSteps).where(eq(designSteps.sessionId, sessionId))).toEqual([]);
  });
});
