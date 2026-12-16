import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import { standInSiteCapture } from "../ai/site-capture";
import { standInDesignModel } from "../ai/stand-in-design-model";
import { diskStorage, type MediaStorage } from "../media/storage";
import { askDesignQuestions, checkedQuestions, designAnswersInWords, questionsFor, QUESTION_RUNS_MAX, saveQuestionAnswers } from "./design-questions";
import { addWizardLink } from "./inspiration";
import { DEFAULT_QUESTIONS } from "./question-topics";
import { aiCalls, workspaces } from "../db/schema";
import { eq } from "drizzle-orm";
import { saveWizardBrief, saveWizardPurpose, startWizard, wizardFor } from "./site-wizards";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;
beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-questions-")));
});

async function given(brief = "") {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  const wizardId = await startWizard(db, designer, { artistId: artist.id, genre: "Punk" });
  await saveWizardPurpose(db, designer, wizardId, "touring");
  if (brief) await saveWizardBrief(db, designer, wizardId, brief);
  return { designer, wizardId };
}

const none = { kind: "none" as const, colours: [], font: "" };

describe("design questions in the New Site wizard", () => {
  it("keeps each call for AI spend under the Workspace, and asks nothing while Band CMS has paused the creator (#277)", async () => {
    const { designer, wizardId } = await given();
    await askDesignQuestions(db, designer, wizardId, standInDesignModel(), storage);
    const calls = await db.select().from(aiCalls);
    expect(calls).toMatchObject([{ workspaceId: designer.workspaceId, siteId: null, designSessionId: null }]);

    await saveWizardBrief(db, designer, wizardId, "Something new.");
    await db.update(workspaces).set({ aiPausedAt: new Date() }).where(eq(workspaces.id, designer.workspaceId));
    const model = standInDesignModel();
    await expect(askDesignQuestions(db, designer, wizardId, model, storage)).rejects.toMatchObject({ code: "ai-paused" });
    expect(model.requests.questions).toHaveLength(0);
  });

  it("asks every core topic the brief leaves open, plus the creator's own, from what the Designer said", async () => {
    const { designer, wizardId } = await given("A dark site, please.");
    const model = standInDesignModel();
    await askDesignQuestions(db, designer, wizardId, model, storage);

    expect(model.requests.questions[0]).toMatchObject({ artistName: "The Undertones", genre: "Punk", purpose: expect.any(String), brief: "A dark site, please." });
    const asked = await questionsFor(db, designer, wizardId);
    expect(asked.skipped).toEqual(["light-dark"]);
    expect(asked.questions!.map((q) => q.id)).toEqual(["loudness", "type", "colours", "extra-1"]);
    expect(asked.stale).toBe(false);
  });

  it("falls back to the plain question for a core topic the model leaves out or gets wrong, and keeps at most 3 extras", () => {
    const extra = (n: number) => ({ topic: "extra", question: `Extra ${n}?`, answers: [{ label: "Yes", picture: none }, { label: "No", picture: none }] });
    const { questions, skipped } = checkedQuestions({
      answeredByBrief: ["type"],
      questions: [
        // Only one usable answer: replaced by the plain question.
        { topic: "colours", question: "Which colours?", answers: [{ label: "Red", picture: { kind: "palette", colours: ["#ff0000", "nonsense"], font: "" } }, { label: "", picture: none }] },
        { topic: "loudness", question: "How loud?", answers: [{ label: "Quiet", picture: { kind: "type", colours: [], font: "Not A Library Font" } }, { label: "Loud", picture: { kind: "palette", colours: ["#FF0000", "#00ff00"], font: "" } }] },
        extra(1),
        extra(2),
        { topic: "extra", question: "", answers: [] },
        extra(3),
        extra(4),
      ],
    });
    expect(skipped).toEqual(["type"]);
    expect(questions.map((q) => q.id)).toEqual(["light-dark", "loudness", "colours", "extra-1", "extra-2", "extra-3"]);
    expect(questions.find((q) => q.id === "colours")!.question).toBe(DEFAULT_QUESTIONS.colours.question);
    // A font not in the library shows no picture; colours are tidied.
    expect(questions.find((q) => q.id === "loudness")!.answers).toEqual([
      { label: "Quiet", picture: null },
      { label: "Loud", picture: { kind: "palette", colours: ["#ff0000", "#00ff00"] } },
    ]);
    expect(questions.every((q) => q.answers.every((a) => a.label))).toBe(true);
  });

  it("saves an answer or 'you choose' for each question, unanswered ones as 'you choose', and gives them to the creator in words", async () => {
    const { designer, wizardId } = await given();
    await askDesignQuestions(db, designer, wizardId, standInDesignModel(), storage);
    await expect(saveQuestionAnswers(db, designer, wizardId, { "light-dark": "9" })).rejects.toMatchObject({ code: "wizard-answer-unknown", field: "light-dark" });
    await saveQuestionAnswers(db, designer, wizardId, { "light-dark": "1", loudness: "you-choose" });

    const asked = await questionsFor(db, designer, wizardId);
    expect(asked.answers).toMatchObject({ "light-dark": 1, loudness: "you-choose", type: "you-choose", colours: "you-choose", "extra-1": "you-choose" });
    expect((await wizardFor(db, designer, wizardId)).answered.has("questions")).toBe(true);
    const words = designAnswersInWords({ questions: asked.questions, questionAnswers: asked.answers }, false);
    expect(designAnswersInWords({ questions: asked.questions, questionAnswers: asked.answers }, true)).toEqual([]);
    expect(words[0]).toBe("Should the Site be light or dark? Dark: pale words on a dark background");
    expect(words[1]).toBe("How loud should the look be? Not sure: you choose.");
  });

  it("marks the questions out of date when the answers change, keeping answers to the same questions when asked again", async () => {
    const { designer, wizardId } = await given();
    await askDesignQuestions(db, designer, wizardId, standInDesignModel(), storage);
    await saveQuestionAnswers(db, designer, wizardId, { "light-dark": "0" });
    await saveWizardBrief(db, designer, wizardId, "Loud, please");
    expect((await questionsFor(db, designer, wizardId)).stale).toBe(true);

    await askDesignQuestions(db, designer, wizardId, standInDesignModel(), storage);
    const asked = await questionsFor(db, designer, wizardId);
    expect(asked.stale).toBe(false);
    expect(asked.skipped).toEqual(["loudness"]);
    expect(asked.answers).toMatchObject({ "light-dark": 0 });
    expect(asked.answers).not.toHaveProperty("loudness");
  });

  it("carries an answer over by its words, not its place, when the answers come back reordered or reworded", async () => {
    const { designer, wizardId } = await given();
    const lightDark = (labels: string[]) => ({ answeredByBrief: [], questions: [{ topic: "light-dark", question: "Light or dark?", answers: labels.map((label) => ({ label, picture: none })) }] });
    const model = standInDesignModel({ questions: [lightDark(["Light", "Dark"]), lightDark(["Dark", "Light"]), lightDark(["Pale", "Night"])] });
    await askDesignQuestions(db, designer, wizardId, model, storage);
    await saveQuestionAnswers(db, designer, wizardId, { "light-dark": "1" });
    await saveWizardBrief(db, designer, wizardId, "Changed once");
    await askDesignQuestions(db, designer, wizardId, model, storage);
    expect((await questionsFor(db, designer, wizardId)).answers["light-dark"]).toBe(0);
    await saveWizardBrief(db, designer, wizardId, "Changed twice");
    await askDesignQuestions(db, designer, wizardId, model, storage);
    expect((await questionsFor(db, designer, wizardId)).answers).not.toHaveProperty("light-dark");
  });

  it("asks at most a few times per wizard, counting failed calls too", async () => {
    const { designer, wizardId } = await given();
    const failing = standInDesignModel({ questions: [{ failed: true }] });
    // Asking again with nothing changed is refused without a call.
    await askDesignQuestions(db, designer, wizardId, standInDesignModel(), storage);
    await expect(askDesignQuestions(db, designer, wizardId, standInDesignModel(), storage)).rejects.toMatchObject({ code: "wizard-questions-current" });
    await saveWizardBrief(db, designer, wizardId, "Changed");
    for (let i = 1; i < QUESTION_RUNS_MAX; i++) await expect(askDesignQuestions(db, designer, wizardId, failing, storage)).rejects.toMatchObject({ code: "wizard-questions-failed" });
    await expect(askDesignQuestions(db, designer, wizardId, standInDesignModel(), storage)).rejects.toMatchObject({ code: "wizard-questions-limit" });
  });

  it("skips the questions when a site is marked the Artist's own", async () => {
    const { designer, wizardId } = await given();
    await addWizardLink(db, designer, wizardId, { url: "https://theundertones.com", note: "", tags: [], ownSite: true, ownSiteConfirmed: true, screenshots: [] }, standInSiteCapture, storage);
    await expect(askDesignQuestions(db, designer, wizardId, standInDesignModel(), storage)).rejects.toMatchObject({ code: "wizard-questions-own-site" });
    expect((await questionsFor(db, designer, wizardId)).ownSite).toBe(true);
    expect((await wizardFor(db, designer, wizardId)).answered.has("questions")).toBe(true);
  });
});
