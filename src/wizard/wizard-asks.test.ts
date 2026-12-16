import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import { standInDesignModel } from "../ai/stand-in-design-model";
import { siteWizardPhotos, siteWizards } from "../db/schema";
import { diskStorage, type MediaStorage } from "../media/storage";
import { confirmWizardAnswers, saveWizardBrief, saveWizardFeatures, saveWizardPurpose, startWizard } from "./site-wizards";
import { answerWizardAsk } from "./wizard-asks";
import { askWizardDirections, wizardDirectionsFor } from "./wizard-directions";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;
beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-wizard-asks-")));
});

/** A checked wizard whose brief makes the stand-in ask for a banner photo first. */
async function askingWizard() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  const wizardId = await startWizard(db, designer, { artistId: artist.id, genre: "Punk" });
  await saveWizardPurpose(db, designer, wizardId, "touring");
  await saveWizardFeatures(db, designer, wizardId, ["news", "gigs"]);
  await saveWizardBrief(db, designer, wizardId, "Loud punk; ask for a photo if you need one.");
  await confirmWizardAnswers(db, designer, wizardId);
  return { designer, wizardId, model: standInDesignModel() };
}

async function photo() {
  const bytes = await sharp({ create: { width: 64, height: 32, channels: 3, background: "#224466" } }).jpeg().toBuffer();
  return new File([new Uint8Array(bytes)], "banner.jpg", { type: "image/jpeg" });
}

describe("Creator asks in the New Site wizard", () => {
  it("asks before offering directions, without counting a set, and waits for the answer", async () => {
    const { designer, wizardId, model } = await askingWizard();

    expect(await askWizardDirections(db, designer, wizardId, model, storage)).toBe("asking");

    const shown = await wizardDirectionsFor(db, designer, wizardId);
    expect(shown.directions).toEqual([]);
    expect(shown.asks).toMatchObject([{ number: 1, kind: "file", open: true, text: expect.stringContaining("home banner") }]);
    const [row] = await db.select({ rounds: siteWizards.directionRounds }).from(siteWizards).where(eq(siteWizards.id, wizardId));
    expect(row.rounds).toBe(0);
    await expect(askWizardDirections(db, designer, wizardId, model, storage)).rejects.toMatchObject({ code: "wizard-asks-open" });
  });

  it("takes a photo as a Site photo, keeps the answers checked, then designs with it and asks no more", async () => {
    const { designer, wizardId, model } = await askingWizard();
    await askWizardDirections(db, designer, wizardId, model, storage);
    const [ask] = (await wizardDirectionsFor(db, designer, wizardId)).asks;

    expect(await answerWizardAsk(db, designer, wizardId, ask.id, { kind: "file", file: await photo() }, storage)).toEqual({ open: false });

    expect(await db.select().from(siteWizardPhotos).where(eq(siteWizardPhotos.wizardId, wizardId))).toMatchObject([{ filename: "banner.jpg" }]);
    expect(await askWizardDirections(db, designer, wizardId, model, storage)).toBe("offered");
    const second = model.requests.wizardDirections[1];
    expect(second.mayAsk).toBe(false);
    expect(second.asked[0].answer).toMatch(/^Sent a photo for the Site, "banner.jpg", 64 by 32 pixels/);
    expect((await wizardDirectionsFor(db, designer, wizardId)).directions).toHaveLength(3);
  });

  it("lets the Designer skip, and refuses a second answer", async () => {
    const { designer, wizardId, model } = await askingWizard();
    await askWizardDirections(db, designer, wizardId, model, storage);
    const [ask] = (await wizardDirectionsFor(db, designer, wizardId)).asks;

    await answerWizardAsk(db, designer, wizardId, ask.id, { kind: "skip" }, storage);

    await expect(answerWizardAsk(db, designer, wizardId, ask.id, { kind: "skip" }, storage)).rejects.toMatchObject({ code: "ask-answered" });
    expect(await askWizardDirections(db, designer, wizardId, model, storage)).toBe("offered");
    expect(model.requests.wizardDirections[1].asked).toEqual([{ asked: ask.text, answer: "Skipped: you choose." }]);
  });
});
