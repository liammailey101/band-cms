import { mkdtemp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { useTestDb } from "../../tests/db";
import { givenArtist, givenStaff, givenWorkspace } from "../../tests/fixtures";
import { setStaffRoles } from "../admin/staff";
import { standInDesignModel } from "../ai/stand-in-design-model";
import { diskStorage, type MediaStorage } from "../media/storage";
import { addWizardPhotos, confirmWizardAnswers, saveWizardFeatures, saveWizardPurpose, startWizard } from "./site-wizards";
import { askWizardDirections, wizardDirectionsFor } from "./wizard-directions";
import { resolveWizardPreview, wizardPreviewAddress, wizardPreviewPhoto, wizardPreviewToken, WIZARD_PREVIEW_LIFETIME_MS } from "./wizard-preview";

const db = useTestDb({ beforeEach, afterAll });
let storage: MediaStorage;
beforeEach(async () => {
  storage = diskStorage(await mkdtemp(path.join(tmpdir(), "bandcms-wizard-preview-")));
});

/** The smallest PNG: one transparent pixel. */
const PNG = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==", "base64");

async function givenDirection() {
  const workspace = await givenWorkspace(db, { slug: "midnight-mango" });
  const designer = await givenStaff(db, { workspaceId: workspace.id, email: "designer@x.test" });
  const artist = await givenArtist(db, { workspaceId: workspace.id, name: "The Undertones" });
  await setStaffRoles(db, workspace.id, designer.id, { [artist.id]: "designer" });
  const wizardId = await startWizard(db, designer, { artistId: artist.id });
  await addWizardPhotos(db, designer, wizardId, [new File([PNG], "band.png", { type: "image/png" })], storage);
  await saveWizardPurpose(db, designer, wizardId, "touring");
  await saveWizardFeatures(db, designer, wizardId, ["news", "gigs"]);
  await confirmWizardAnswers(db, designer, wizardId);
  await askWizardDirections(db, designer, wizardId, standInDesignModel(), storage);
  const [direction] = (await wizardDirectionsFor(db, designer, wizardId)).directions;
  return { artist, direction };
}

const now = new Date("2026-12-15T12:00:00Z");
const segmentsOf = (address: string) => new URL(address).pathname.split("/").filter(Boolean);

describe("previewing a New Site wizard's Design direction", () => {
  it("shows the home Page in the direction's Site frame and CSS, with the wizard's photos and links that stay in the preview", async () => {
    const { artist, direction } = await givenDirection();
    const token = wizardPreviewToken(direction.id, now);
    const preview = await resolveWizardPreview(db, segmentsOf(wizardPreviewAddress("http://preview.bandcms.localhost", token)), now);

    expect(preview).toMatchObject({ artistId: artist.id, resolved: { isPreview: true, pageNumber: 1, hooks: { page: "/" }, served: { kind: "wizard-preview", directionId: direction.id } } });
    const { resolved } = preview!;
    expect(resolved.page.title).toBe("The Undertones");
    expect(resolved.theme?.customCss).toBe(direction.css);
    const header = resolved.page.components.find((c) => c.type === "header")!;
    expect((header.props as { navigation: string }).navigation).toBe(`Home | /_wizard/${token}\nNews | /_wizard/${token}/news\nGigs | /_wizard/${token}/gigs`);
    // The photos lead the Artist's pictures (src/content/sample-artist.ts), served by the preview host.
    const photoId = resolved.media![0].id;
    expect(resolved.media![0].src).toBe(`/_wizard-photo/${token}/${photoId}`);
    expect(resolved.detailPatterns.news).toBe(`/_wizard/${token}/news/{slug}`);
    expect(await wizardPreviewPhoto(db, token, photoId, now)).toMatchObject({ contentType: "image/png" });
  });

  it("shows inner Pages, later pages of their lists, and items through Detail layouts, with no photos placed", async () => {
    const { direction } = await givenDirection();
    const token = wizardPreviewToken(direction.id, now);
    const at = async (address: string) => (await resolveWizardPreview(db, segmentsOf(wizardPreviewAddress("http://preview.bandcms.localhost", token, address)), now))?.resolved;

    const news = await at("/news");
    expect(news).toMatchObject({ basePath: `/_wizard/${token}/news`, hooks: { page: "/news" }, page: { title: "News" } });
    expect(news!.page.components.some((c) => c.type === "news-list")).toBe(true);
    expect(await at("/news/page/2")).toMatchObject({ basePath: `/_wizard/${token}/news`, pageNumber: 2 });
    expect((await at("/news/some-post"))?.detail).toMatchObject({ type: "news" });
    expect(await at("/photos")).toBeUndefined();
  });

  it("refuses a link that isn't genuine or has expired", async () => {
    const { direction } = await givenDirection();
    const token = wizardPreviewToken(direction.id, now);
    expect(await resolveWizardPreview(db, ["_wizard", `${token}x`], now)).toBeNull();
    expect(await resolveWizardPreview(db, ["_wizard", token], new Date(now.getTime() + WIZARD_PREVIEW_LIFETIME_MS + 1000))).toBeNull();
    expect(await resolveWizardPreview(db, ["_design", token], now)).toBeNull();
  });
});
