import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import sharp from "sharp";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import { directionsMessage } from "../ai/design-instructions";
import { standInSiteCapture } from "../ai/site-capture";
import { siteWizardLinks } from "../db/schema";
import { diskStorage, type MediaStorage } from "../media/storage";
import {
  addWizardImage,
  addWizardLink,
  leaveOutWaitingLink,
  removeWizardImage,
  removeWizardLink,
  uploadWaitingShots,
  wizardImageBytes,
  wizardInspiration,
  wizardInspirationForModel,
  WIZARD_IMAGES_MAX,
  WIZARD_LINKS_MAX,
} from "./inspiration";
import { confirmWizardAnswers, saveWizardFeatures, saveWizardPurpose, startWizard, wizardFor } from "./site-wizards";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;
beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-inspiration-")));
});

async function picture(name = "poster.jpg") {
  const bytes = await sharp({ create: { width: 40, height: 30, channels: 3, background: "#aa3311" } }).jpeg().toBuffer();
  return new File([new Uint8Array(bytes)], name, { type: "image/jpeg" });
}

const link = (url: string, more: Partial<Parameters<typeof addWizardLink>[3]> = {}) => ({ url, note: "", tags: [], ownSite: false, ownSiteConfirmed: false, screenshots: [], ...more });

async function given() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const owner = await givenStaff(db, { workspaceId: workspace.id, email: "owner@x.test", isOwner: true });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  const wizardId = await startWizard(db, designer, { artistId: artist.id });
  return { owner, designer, artist, wizardId };
}

describe("inspiration in the New Site wizard", () => {
  it("keeps up to five images, each with its note and tags, and removes one", async () => {
    const { designer, wizardId } = await given();
    await addWizardImage(db, designer, wizardId, { file: await picture(), note: " The torn paper ", tags: ["type", "colours", "type"] }, storage);
    const [first] = (await wizardInspiration(db, wizardId)).images;
    expect(first).toMatchObject({ filename: "poster.jpg", note: "The torn paper", tags: ["colours", "type"] });
    expect((await wizardImageBytes(db, designer, wizardId, first.id, storage))?.contentType).toBe("image/jpeg");

    for (let i = 1; i < WIZARD_IMAGES_MAX; i++) await addWizardImage(db, designer, wizardId, { file: await picture(), note: "", tags: [] }, storage);
    await expect(addWizardImage(db, designer, wizardId, { file: await picture(), note: "", tags: [] }, storage)).rejects.toMatchObject({ code: "wizard-images-too-many" });

    await removeWizardImage(db, designer, wizardId, first.id, storage);
    expect((await wizardInspiration(db, wizardId)).images).toHaveLength(WIZARD_IMAGES_MAX - 1);
    expect(await wizardImageBytes(db, designer, wizardId, first.id, storage)).toBeNull();
  });

  it("refuses an image that is missing, not a picture, or has an unknown tag or a long note", async () => {
    const { designer, wizardId } = await given();
    const add = (sent: Parameters<typeof addWizardImage>[3]) => addWizardImage(db, designer, wizardId, sent, storage);
    await expect(add({ file: null, note: "", tags: [] })).rejects.toMatchObject({ code: "wizard-image-missing", field: "image" });
    await expect(add({ file: new File(["%PDF"], "a.pdf"), note: "", tags: [] })).rejects.toMatchObject({ code: "brief-image-unsupported" });
    await expect(add({ file: await picture(), note: "", tags: ["sparkle"] })).rejects.toMatchObject({ code: "wizard-tag-unknown", field: "tags" });
    await expect(add({ file: await picture(), note: "x".repeat(501), tags: [] })).rejects.toMatchObject({ code: "wizard-note-too-long", field: "note" });
  });

  it("screenshots links, keeps up to five, and lets one that can't be captured wait for screenshots or be left out", async () => {
    const { designer, wizardId } = await given();
    expect(await addWizardLink(db, designer, wizardId, link("https://example.com", { note: "The grid", tags: ["layout"] }), standInSiteCapture, storage)).toBe(false);
    expect(await addWizardLink(db, designer, wizardId, link("https://blocked.example.org"), standInSiteCapture, storage)).toBe(true);
    const [captured, waiting] = (await wizardInspiration(db, wizardId)).links;
    expect(captured).toMatchObject({ url: "https://example.com/", note: "The grid", tags: ["layout"], status: "captured", ownSite: false });
    expect(waiting.status).toBe("waiting");

    await expect(uploadWaitingShots(db, designer, wizardId, waiting.id, [], storage)).rejects.toMatchObject({ code: "reference-screenshots-missing", field: `shots-${waiting.id}` });
    await uploadWaitingShots(db, designer, wizardId, waiting.id, [await picture("shot.jpg")], storage);
    expect((await wizardInspiration(db, wizardId)).links[1].status).toBe("uploaded");
    // Already answered: left as it is.
    await leaveOutWaitingLink(db, designer, wizardId, waiting.id);
    expect((await wizardInspiration(db, wizardId)).links[1].status).toBe("uploaded");

    for (let i = 2; i < WIZARD_LINKS_MAX; i++) await addWizardLink(db, designer, wizardId, link(`https://example${i}.com`), standInSiteCapture, storage);
    await expect(addWizardLink(db, designer, wizardId, link("https://one-more.com"), standInSiteCapture, storage)).rejects.toMatchObject({ code: "wizard-links-too-many" });
    await removeWizardLink(db, designer, wizardId, captured.id, storage);
    expect((await wizardInspiration(db, wizardId)).links).toHaveLength(WIZARD_LINKS_MAX - 1);
  });

  it("refuses a link that isn't a public web address", async () => {
    const { designer, wizardId } = await given();
    await expect(addWizardLink(db, designer, wizardId, link("http://localhost:3000"), standInSiteCapture, storage)).rejects.toMatchObject({ code: "reference-url-invalid", field: "url" });
    await expect(addWizardLink(db, designer, wizardId, link("not a site"), standInSiteCapture, storage)).rejects.toMatchObject({ code: "reference-url-invalid" });
  });

  it("marks one link the Artist's own site only once confirmed, recording who and when", async () => {
    const { designer, wizardId } = await given();
    await expect(addWizardLink(db, designer, wizardId, link("https://theundertones.com", { ownSite: true }), standInSiteCapture, storage)).rejects.toMatchObject({ code: "wizard-own-site-unconfirmed" });
    await addWizardLink(db, designer, wizardId, link("https://theundertones.com", { ownSite: true, ownSiteConfirmed: true }), standInSiteCapture, storage);
    const [row] = await db.select().from(siteWizardLinks);
    expect(row).toMatchObject({ ownSite: true, ownSiteConfirmedBy: designer.id, ownSiteConfirmedAt: expect.any(Date) });
    await expect(addWizardLink(db, designer, wizardId, link("https://other.com", { ownSite: true, ownSiteConfirmed: true }), standInSiteCapture, storage)).rejects.toMatchObject({ code: "wizard-own-site-taken", field: "url" });
  });

  it("marks the steps answered and asks for the answers to be checked again", async () => {
    const { designer, wizardId } = await given();
    await saveWizardPurpose(db, designer, wizardId, "touring");
    await saveWizardFeatures(db, designer, wizardId, ["gigs"]);
    await confirmWizardAnswers(db, designer, wizardId);
    await addWizardImage(db, designer, wizardId, { file: await picture(), note: "", tags: [] }, storage);
    const wizard = await wizardFor(db, designer, wizardId);
    expect(wizard.answered.has("images")).toBe(true);
    expect(wizard.answered.has("links")).toBe(false);
    expect(wizard.checkedAt).toBeNull();
  });

  it("gives the model every note and tag, and tells it to match the Artist's own site", async () => {
    const { designer, wizardId } = await given();
    await addWizardImage(db, designer, wizardId, { file: await picture(), note: "The torn paper", tags: ["colours", "mood"] }, storage);
    await addWizardLink(db, designer, wizardId, link("https://example.com", { note: "Clean grid", tags: ["layout"] }), standInSiteCapture, storage);
    await addWizardLink(db, designer, wizardId, link("https://blocked.example.org"), standInSiteCapture, storage);
    await addWizardLink(db, designer, wizardId, link("https://theundertones.com", { ownSite: true, ownSiteConfirmed: true }), standInSiteCapture, storage);

    const { images, references } = await wizardInspirationForModel(db, wizardId, storage);
    expect(images).toMatchObject([{ number: 1, note: "The torn paper", tags: ["colours", "mood"], mediaId: null, base64: expect.any(String) }]);
    // The site still waiting for screenshots isn't sent, and the numbers leave no gap for it.
    expect(references).toMatchObject([
      { number: 1, url: "https://example.com/", tags: ["layout"], ownSite: false },
      { number: 2, url: "https://theundertones.com/", ownSite: true },
    ]);

    const message = directionsMessage({ artistName: "The Undertones", siteName: "Main", brief: "Punk", images, references, templates: [], classNames: "", fonts: [] } as unknown as Parameters<typeof directionsMessage>[0]);
    expect(message).toContain("The torn paper. Take its colours, mood.");
    expect(message).toContain("Clean grid. Take its layout.");
    expect(message).toMatch(/theundertones\.com.*own current site.*match its look closely/);
  });
});
