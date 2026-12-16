import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import { standInSiteCapture } from "../ai/site-capture";
import { standInDesignModel } from "../ai/stand-in-design-model";
import type { WireframeLook } from "../ai/design-model";
import { diskStorage, type MediaStorage } from "../media/storage";
import { addWizardLink } from "./inspiration";
import { confirmWizardAnswers, saveWizardBrief, saveWizardFeatures, saveWizardPurpose, startWizard } from "./site-wizards";
import {
  askWizardDirections,
  checkWireframeLook,
  DIRECTION_MIXES_MAX,
  mixWizardDirections,
  OPEN_DRAFTS_MAX,
  pageKindsFor,
  swapSiteWireframe,
  wizardDirectionsFor,
} from "./wizard-directions";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;
beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-directions-")));
});

async function givenWorkspaceWithDesigner() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  return { workspace, designer, artist };
}

async function checkedWizard(who: Awaited<ReturnType<typeof givenWorkspaceWithDesigner>>, brief = "Loud punk, please.") {
  const wizardId = await startWizard(db, who.designer, { artistId: who.artist.id, genre: "Punk" });
  await saveWizardPurpose(db, who.designer, wizardId, "touring");
  await saveWizardFeatures(db, who.designer, wizardId, ["news", "gigs", "about", "contact"]);
  await saveWizardBrief(db, who.designer, wizardId, brief);
  await confirmWizardAnswers(db, who.designer, wizardId);
  return wizardId;
}

const look = (over: Partial<WireframeLook> = {}): WireframeLook => ({
  name: "Loud",
  why: "Because.",
  siteWireframe: "top-bar",
  pages: [
    { kind: "home", wireframe: "hero-led" },
    { kind: "news", wireframe: "news-card-grid" },
  ],
  css: "body { color: #111; }",
  ...over,
});

describe("the Pages a wizard's features need", () => {
  it("is Home, then each ticked feature's kinds of Page, in feature order", () => {
    expect(pageKindsFor(["contact", "gigs", "about", "news"], "touring")).toEqual(["home", "news", "gigs", "about", "lineup", "enquiry"]);
  });

  it("makes the contact form a booking page for a Site for getting booked, and gives a shop link no Page", () => {
    expect(pageKindsFor(["contact", "shop"], "get-booked")).toEqual(["home", "book-us"]);
  });
});

describe("checking a direction the model gave", () => {
  const kinds = ["home", "news"] as const;

  it("keeps one Page wireframe for each kind asked for, in that order", () => {
    const checked = checkWireframeLook(look({ pages: [{ kind: "news", wireframe: "news-text-index" }, { kind: "home", wireframe: "tour-led" }] }), [...kinds]);
    expect(checked).toMatchObject({ ok: true, look: { pages: [{ kind: "home", wireframe: "tour-led" }, { kind: "news", wireframe: "news-text-index" }] } });
  });

  it.each([
    [look({ siteWireframe: "nope" }), /not a Site wireframe/],
    [look({ pages: [{ kind: "home", wireframe: "hero-led" }] }), /exactly one Page wireframe for news/],
    [look({ pages: [{ kind: "home", wireframe: "hero-led" }, { kind: "news", wireframe: "gigs-table" }] }), /not a news Page wireframe/],
    [look({ pages: [...look().pages, { kind: "gigs", wireframe: "gigs-table" }] }), /not one of the kinds of Page asked for/],
    [look({ css: "body { color: red; } @import url(x.css);" }), /./],
  ])("refuses one it can't use, saying what to fix", (answer, problem) => {
    const checked = checkWireframeLook(answer, [...kinds]);
    expect(checked.ok).toBe(false);
    if (!checked.ok) expect(checked.problem).toMatch(problem);
  });
});

describe("Design directions in the New Site wizard", () => {
  it("offers three directions on wireframes for the Pages the features need, from everything the Designer said", async () => {
    const who = await givenWorkspaceWithDesigner();
    const wizardId = await checkedWizard(who);
    const model = standInDesignModel();
    await askWizardDirections(db, who.designer, wizardId, model, storage);

    const asked = model.requests.wizardDirections[0];
    expect(asked).toMatchObject({ artistName: "The Undertones", genre: "Punk", brief: "Loud punk, please.", count: 3, matchOwnSite: false, earlier: [] });
    expect(asked.pageKinds.map((k) => k.kind)).toEqual(["home", "news", "gigs", "about", "lineup", "enquiry"]);
    const shown = await wizardDirectionsFor(db, who.designer, wizardId);
    expect(shown.directions.map((d) => [d.number, d.origin, d.round])).toEqual([
      [1, "offered", 1],
      [2, "offered", 1],
      [3, "offered", 1],
    ]);
    expect(new Set(shown.directions.map((d) => d.siteWireframe)).size).toBe(3);
    expect(shown.directions[0].pages.map((p) => p.kind)).toEqual(["home", "news", "gigs", "about", "lineup", "enquiry"]);
    expect(shown.roundsLeft).toBe(1);
  });

  it("is refused until the answers are checked", async () => {
    const who = await givenWorkspaceWithDesigner();
    const wizardId = await checkedWizard(who);
    await saveWizardBrief(db, who.designer, wizardId, "Changed my mind.");
    await expect(askWizardDirections(db, who.designer, wizardId, standInDesignModel(), storage)).rejects.toMatchObject({ code: "wizard-not-checked" });
  });

  it("gives a second set unlike the first, then no more", async () => {
    const who = await givenWorkspaceWithDesigner();
    const wizardId = await checkedWizard(who);
    const model = standInDesignModel();
    await askWizardDirections(db, who.designer, wizardId, model, storage);
    await askWizardDirections(db, who.designer, wizardId, model, storage);

    expect(model.requests.wizardDirections[1].earlier).toHaveLength(3);
    const shown = await wizardDirectionsFor(db, who.designer, wizardId);
    expect(shown.directions.map((d) => d.number)).toEqual([1, 2, 3, 4, 5, 6]);
    expect(shown.roundsLeft).toBe(0);
    await expect(askWizardDirections(db, who.designer, wizardId, model, storage)).rejects.toMatchObject({ code: "wizard-directions-limit" });
  });

  it("sends a direction back once with what was wrong, and doesn't count a set the model failed to give", async () => {
    const who = await givenWorkspaceWithDesigner();
    const wizardId = await checkedWizard(who);
    const bad = [look({ siteWireframe: "nope" })];
    const model = standInDesignModel({ wizardDirections: [bad, bad, { failed: true }] });
    // Neither try usable: no directions, and the set is not counted.
    await expect(askWizardDirections(db, who.designer, wizardId, model, storage)).rejects.toMatchObject({ code: "wizard-directions-failed" });
    expect(model.requests.wizardDirections[1].retry?.problem).toMatch(/Give exactly 3 directions.*not a Site wireframe/);
    await expect(askWizardDirections(db, who.designer, wizardId, model, storage)).rejects.toMatchObject({ code: "wizard-directions-failed" });
    expect((await wizardDirectionsFor(db, who.designer, wizardId)).roundsLeft).toBe(2);
  });

  it("allows directions on at most 3 draft wizards in a Workspace at once", async () => {
    const who = await givenWorkspaceWithDesigner();
    const model = standInDesignModel();
    for (let i = 0; i < OPEN_DRAFTS_MAX; i++) await askWizardDirections(db, who.designer, await checkedWizard(who), model, storage);
    const fourth = await checkedWizard(who);
    await expect(askWizardDirections(db, who.designer, fourth, model, storage)).rejects.toMatchObject({ code: "wizard-drafts-limit" });
    expect((await wizardDirectionsFor(db, who.designer, fourth)).roundsLeft).toBe(2);
  });

  it("matching the Artist's own site, offers one faithful direction with no design answers", async () => {
    const who = await givenWorkspaceWithDesigner();
    const wizardId = await checkedWizard(who);
    await addWizardLink(db, who.designer, wizardId, { url: "https://theundertones.example", note: "", tags: [], ownSite: true, ownSiteConfirmed: true, screenshots: [] }, standInSiteCapture, storage);
    await confirmWizardAnswers(db, who.designer, wizardId);
    const model = standInDesignModel();
    await askWizardDirections(db, who.designer, wizardId, model, storage);

    expect(model.requests.wizardDirections[0]).toMatchObject({ count: 1, matchOwnSite: true, answers: [] });
    expect(model.requests.wizardDirections[0].references[0]).toMatchObject({ ownSite: true });
    const shown = await wizardDirectionsFor(db, who.designer, wizardId);
    expect(shown.directions.map((d) => [d.number, d.origin])).toEqual([[1, "match"]]);
    // One faithful version: no second set.
    await expect(askWizardDirections(db, who.designer, wizardId, model, storage)).rejects.toMatchObject({ code: "wizard-directions-limit" });
    expect((await wizardDirectionsFor(db, who.designer, wizardId)).directions).toHaveLength(1);
  });

  it("gives back a set or mix when asking throws", async () => {
    const who = await givenWorkspaceWithDesigner();
    const wizardId = await checkedWizard(who);
    const model = standInDesignModel();
    await askWizardDirections(db, who.designer, wizardId, model, storage);
    const throwing = { ...model, wizardDirections: () => Promise.reject(new Error("boom")), wizardMix: () => Promise.reject(new Error("boom")) };
    await expect(askWizardDirections(db, who.designer, wizardId, throwing, storage)).rejects.toThrow("boom");
    await expect(mixWizardDirections(db, who.designer, wizardId, { instruction: "1 and 2" }, throwing, storage)).rejects.toThrow("boom");
    expect(await wizardDirectionsFor(db, who.designer, wizardId)).toMatchObject({ roundsLeft: 1, mixesLeft: DIRECTION_MIXES_MAX });
  });

  it("mixes directions as the Designer asks, and swaps a Site wireframe without the model, both counting as mixes", async () => {
    const who = await givenWorkspaceWithDesigner();
    const wizardId = await checkedWizard(who);
    const model = standInDesignModel();
    await askWizardDirections(db, who.designer, wizardId, model, storage);
    await mixWizardDirections(db, who.designer, wizardId, { instruction: "the colours of 2 with the type of 1" }, model, storage);
    expect(model.requests.wizardMixes[0].offered.map((l) => l.number)).toEqual([1, 2, 3]);

    const [first] = (await wizardDirectionsFor(db, who.designer, wizardId)).directions;
    const other = first.siteWireframe === "minimal" ? "top-bar" : "minimal";
    await swapSiteWireframe(db, who.designer, wizardId, first.id, other);
    await expect(swapSiteWireframe(db, who.designer, wizardId, first.id, first.siteWireframe)).rejects.toMatchObject({ code: "wizard-wireframe-same" });

    const shown = await wizardDirectionsFor(db, who.designer, wizardId);
    expect(shown.directions.slice(3).map((d) => [d.number, d.origin, d.asked])).toEqual([
      [4, "mix", "the colours of 2 with the type of 1"],
      [5, "swap", expect.stringMatching(/^Direction 1 with the .+ Site wireframe$/)],
    ]);
    expect(shown.directions[4]).toMatchObject({ siteWireframe: other, css: first.css, pages: first.pages });
    expect(model.requests.wizardMixes).toHaveLength(1);
    expect(shown.mixesLeft).toBe(DIRECTION_MIXES_MAX - 2);

    await mixWizardDirections(db, who.designer, wizardId, { instruction: "3 but calmer" }, model, storage);
    await expect(swapSiteWireframe(db, who.designer, wizardId, first.id, ["top-bar", "side-nav", "minimal"].find((w) => w !== first.siteWireframe)!)).rejects.toMatchObject({ code: "wizard-mixes-limit" });
  });

  it("doesn't count a mix the model failed to give", async () => {
    const who = await givenWorkspaceWithDesigner();
    const wizardId = await checkedWizard(who);
    const model = standInDesignModel({ wizardMixes: [{ refused: true }] });
    await askWizardDirections(db, who.designer, wizardId, model, storage);
    await expect(mixWizardDirections(db, who.designer, wizardId, { instruction: "1 and 2" }, model, storage)).rejects.toMatchObject({ code: "wizard-mix-refused" });
    expect((await wizardDirectionsFor(db, who.designer, wizardId)).mixesLeft).toBe(DIRECTION_MIXES_MAX);
  });

  it("is only for those who may work on the wizard", async () => {
    const who = await givenWorkspaceWithDesigner();
    const wizardId = await checkedWizard(who);
    const other = await givenStaff(db, { workspaceId: who.workspace.id, email: "other@x.test" });
    await setStaffRoles(db, who.workspace.id, other.id, { [who.artist.id]: "designer" });
    await expect(askWizardDirections(db, other, wizardId, standInDesignModel(), storage)).rejects.toMatchObject({ code: "wizard-not-found" });
  });
});
