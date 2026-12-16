import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { eq } from "drizzle-orm";
import sharp from "sharp";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { createSite } from "../admin/artists";
import { setStaffRoles } from "../admin/staff";
import { creatorAsks, designSteps, media, themeVersions } from "../db/schema";
import { diskStorage, type MediaStorage } from "../media/storage";
import { DEFAULT_WIREFRAMES } from "../wireframes/wireframes";
import { asksFrom } from "./creator-asks";
import { grantStepPack } from "./creator-purchase";
import { siteRefineSession } from "./design-sessions";
import { answerStepAsk, designStepsFor, takeDesignStep } from "./design-steps";
import { standInDesignModel } from "./stand-in-design-model";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;
beforeAll(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-asks-")));
});

/** A Site built from the default wireframes with a step pack, refined by a Designer in its own refine session. */
async function given() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  const site = { ...(await createSite(db, workspace.id, artist.id, { name: "Main", subdomain: "undertones" }, { wireframes: DEFAULT_WIREFRAMES })), artistId: artist.id };
  await grantStepPack(db, site.id);
  const sessionId = await siteRefineSession(db, designer, site);
  return { designer, artist, site, sessionId, model: standInDesignModel() };
}

async function photo(name = "banner.jpg", width = 64) {
  const bytes = await sharp({ create: { width, height: 32, channels: 3, background: "#224466" } }).jpeg().toBuffer();
  return new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });
}

const asksOf = (stepId: string) => db.select().from(creatorAsks).where(eq(creatorAsks.stepId, stepId)).orderBy(creatorAsks.number);
const versions = async (siteId: string) => (await db.select().from(themeVersions).where(eq(themeVersions.siteId, siteId))).length;

describe("Creator asks in a refining step", () => {
  it("lets the creator ask before changing anything, and waits for the answers", async () => {
    const { designer, site, sessionId, model } = await given();
    const before = await versions(site.id);

    const result = await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Redo the banner, ask me and ask for a photo", pictures: [] }, model);

    expect(result).toEqual({ number: 1, ok: true, asking: true });
    const [step] = await db.select().from(designSteps).where(eq(designSteps.sessionId, sessionId));
    expect(step).toMatchObject({ status: "asking", reply: "Stand-in step: I need something from you first.", allowance: "pack" });
    expect(await asksOf(step.id)).toMatchObject([
      { number: 1, kind: "question", text: "Should the header feel calm or loud?", choices: ["Calm", "Loud"], answeredAt: null },
      { number: 2, kind: "file", text: expect.stringContaining("2,000 pixels across"), choices: [] },
    ]);
    expect(await versions(site.id)).toBe(before);
    // Another step waits until these are answered.
    await expect(takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Darker", pictures: [] }, model)).rejects.toMatchObject({ code: "design-step-asking" });
    // The asks are listed with the step.
    const { steps } = await designStepsFor(db, designer, site.id, sessionId);
    expect(steps[0]).toMatchObject({ status: "asking", asks: [{ number: 1, open: true }, { number: 2, open: true }] });
  });

  it("carries the same step on once every ask is answered, with the answers and the photo, at no extra cost", async () => {
    const { designer, artist, site, sessionId, model } = await given();
    await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Redo the banner, ask me and ask for a photo", pictures: [] }, model);
    const [step] = await db.select().from(designSteps).where(eq(designSteps.sessionId, sessionId));
    const [question, file] = await asksOf(step.id);

    expect(await answerStepAsk(db, designer, site.id, sessionId, question.id, { kind: "answer", answer: "Loud" }, model, { storage })).toEqual({ number: 1, carriedOn: false, ok: true, asking: true });
    expect(model.requests.steps).toHaveLength(1);

    const carried = await answerStepAsk(db, designer, site.id, sessionId, file.id, { kind: "file", file: await photo() }, model, { storage });

    expect(carried).toEqual({ number: 1, carriedOn: true, ok: true });
    const continued = model.requests.steps[1];
    expect(continued).toMatchObject({ mayAsk: false, suggestion: "Redo the banner, ask me and ask for a photo" });
    expect(continued.answers[0]).toEqual({ asked: "Should the header feel calm or loud?", answer: "Loud" });
    expect(continued.answers[1].answer).toMatch(/^Sent a photo, "banner.jpg", 64 by 32 pixels, media id [0-9a-f-]{36}\./);
    const [after] = await db.select().from(designSteps).where(eq(designSteps.id, step.id));
    expect(after.status).toBe("done");
    // The photo is in the Artist's media library, its alt text still to write before it can be published.
    const [sent] = await db.select().from(media).where(eq(media.artistId, artist.id));
    expect(sent).toMatchObject({ filename: "banner.jpg", altText: null });
    expect((await asksOf(step.id))[1]).toMatchObject({ mediaId: sent.id, answeredBy: designer.id });
    // One step from the pack, however many requests it took.
    expect(await db.select().from(designSteps)).toHaveLength(1);
  });

  it("lets the Designer skip every ask, and the creator chooses", async () => {
    const { designer, site, sessionId, model } = await given();
    await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Ask me about the header", pictures: [] }, model);
    const [step] = await db.select().from(designSteps).where(eq(designSteps.sessionId, sessionId));
    const [question] = await asksOf(step.id);

    expect(await answerStepAsk(db, designer, site.id, sessionId, question.id, { kind: "skip" }, model, { storage })).toEqual({ number: 1, carriedOn: true, ok: true });
    expect(model.requests.steps[1].answers).toEqual([{ asked: "Should the header feel calm or loud?", answer: "Skipped: you choose." }]);
    expect(await asksOf(step.id)).toMatchObject([{ skipped: true, answer: null }]);
    // The next step can start.
    expect(await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "Darker", pictures: [] }, model)).toEqual({ number: 2, ok: true });
  });

  it("refuses an empty answer, a file that isn't a photo, and a second answer", async () => {
    const { designer, site, sessionId, model } = await given();
    await takeDesignStep(db, designer, site.id, sessionId, { suggestion: "ask me and ask for a photo", pictures: [] }, model);
    const [step] = await db.select().from(designSteps).where(eq(designSteps.sessionId, sessionId));
    const [question, file] = await asksOf(step.id);

    await expect(answerStepAsk(db, designer, site.id, sessionId, question.id, { kind: "answer", answer: "  " }, model, { storage })).rejects.toMatchObject({ code: "ask-answer-missing" });
    const text = new File(["not a photo"], "notes.txt", { type: "text/plain" });
    await expect(answerStepAsk(db, designer, site.id, sessionId, file.id, { kind: "file", file: text }, model, { storage })).rejects.toMatchObject({ code: "ask-file-unsupported" });
    await answerStepAsk(db, designer, site.id, sessionId, question.id, { kind: "answer", answer: "Calm" }, model, { storage });
    await expect(answerStepAsk(db, designer, site.id, sessionId, question.id, { kind: "answer", answer: "Loud" }, model, { storage })).rejects.toMatchObject({ code: "ask-answered" });
    await expect(answerStepAsk(db, designer, site.id, sessionId, "not-an-id", { kind: "skip" }, model, { storage })).rejects.toMatchObject({ code: "ask-not-found" });
  });
});

describe("tidying the creator's asks", () => {
  it("keeps at most two, drops empty ones, cuts long text and keeps choices only on questions", () => {
    const long = "x".repeat(600);
    expect(
      asksFrom([
        { kind: "question", text: "  ", choices: [] },
        { kind: "question", text: "Calm or loud?", choices: ["Calm", "Calm", " Loud ", "", "a", "b", "c"] },
        { kind: "file", text: long },
        { kind: "question", text: "A third?", choices: [] },
      ]),
    ).toEqual([
      { kind: "question", text: "Calm or loud?", choices: ["Calm", "Loud", "a", "b"] },
      { kind: "file", text: "x".repeat(500), choices: [] },
    ]);
  });
});
