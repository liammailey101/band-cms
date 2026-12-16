import { randomUUID } from "node:crypto";
import { and, asc, eq } from "drizzle-orm";
import { checkedSiteFields, insertSite } from "../admin/artists";
import type { Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { checkDesign, type DesignCheckRun } from "../ai/design-checks";
import { syncBillingAfterChange } from "../billing/billing";
import type { BillingGateway } from "../billing/gateway";
import type { Db } from "../db/client";
import { artistProfiles, artists, designSessions, media, siteWizardDirections, siteWizardPhotos, siteWizards, sites, staff, workspaces } from "../db/schema";
import type { Mailer } from "../email/mailer";
import { inspectUpload } from "../media/inspect";
import { cleanFilename, newMediaRow, storeMediaFiles } from "../media/media";
import { mediaStorage, type MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import type { PageKind } from "../wireframes/wireframes";
import { lockWizard, requireWizard, wizardPhotoKey } from "./site-wizards";

/**
 * Building a Design direction (#296): the New Site wizard's end. An owner
 * presses Build and, in one transaction, the Artist (if new), the Site, its
 * Pages as Drafts on the direction's wireframes, an unpublished Theme version
 * with its CSS, and the wizard's photos in the Artist's media library all
 * appear, and the wizard goes. If anything fails, only the wizard is left.
 * A Designer can't build (it adds a billed Site): they ask the owners.
 */

/** A Designer may ask the owners to build once an hour per wizard. */
export const BUILD_ASK_AGAIN_AFTER_MS = 3600_000;

type BuildOptions = {
  storage?: MediaStorage;
  /** Checks the built Site for accessibility after (src/ai/design-checks.ts); left out, no check runs. */
  check?: DesignCheckRun;
  /** For billing (null: no payment service, as in tests); left out, the configured one. */
  gateway?: BillingGateway | null;
};

/**
 * Store a wizard's photos as the Artist's media files, ahead of the
 * transaction that adds their media rows (newMediaRow). `discardAll` takes
 * the files away again if that transaction fails; nothing is left behind if
 * storing itself fails.
 */
export async function storeWizardPhotos(db: Db, storage: MediaStorage, wizardId: string, artistId: string) {
  const photos = await db.select().from(siteWizardPhotos).where(eq(siteWizardPhotos.wizardId, wizardId)).orderBy(asc(siteWizardPhotos.createdAt), asc(siteWizardPhotos.id));
  const stored: { files: Awaited<ReturnType<typeof storeMediaFiles>>; filename: string }[] = [];
  const discardAll = () => Promise.all(stored.map((s) => s.files.discard()));
  try {
    for (const photo of photos) {
      const bytes = await storage.get(wizardPhotoKey(wizardId, photo.id));
      if (!bytes) continue;
      const inspected = await inspectUpload(bytes);
      if (!inspected.ok || inspected.kind !== "image") continue;
      stored.push({ files: await storeMediaFiles(storage, artistId, bytes, inspected), filename: cleanFilename(photo.filename) });
    }
  } catch (error) {
    await discardAll();
    throw error;
  }
  return { stored, discardAll };
}

/** A wizard's direction, if it is one of this wizard's. */
export async function directionOf(db: Db, wizardId: string, directionId: string) {
  const [direction] = isUuid(directionId)
    ? await db.select().from(siteWizardDirections).where(and(eq(siteWizardDirections.id, directionId), eq(siteWizardDirections.wizardId, wizardId)))
    : [];
  if (!direction) throw new WorkspaceError("wizard-direction-not-found");
  return direction;
}

/** The name of the Artist a wizard is for, for the build screen and emails. */
async function artistNameOf(db: Db, row: { artistId: string | null; newArtistName: string | null }) {
  if (!row.artistId) return row.newArtistName ?? "";
  const [artist] = await db.select({ name: artists.name }).from(artists).where(eq(artists.id, row.artistId));
  return artist?.name ?? "";
}

/** What the build screen shows about a direction: which it is, and the Artist the Site is for. */
export async function directionToBuild(db: Db, actor: Actor, wizardId: string, directionId: string) {
  const row = await requireWizard(db, actor, wizardId);
  const direction = await directionOf(db, wizardId, directionId);
  const [site] = row.siteId ? await db.select({ id: sites.id, name: sites.name }).from(sites).where(eq(sites.id, row.siteId)) : [];
  return { number: direction.number, name: direction.name, artistName: await artistNameOf(db, row), newArtist: row.artistId === null, redesigns: site ?? null };
}

/**
 * Build the Site from a direction (owners only). Returns the new Site and
 * the Design session its look is refined in. The Design check then runs
 * when `check` is given; billing syncs either way.
 */
export async function buildWizardDirection(
  db: Db,
  actor: Actor,
  wizardId: string,
  directionId: string,
  input: { name: string; subdomain: string },
  options: BuildOptions = {},
) {
  if (!actor.isOwner) throw new WorkspaceError("wizard-build-owners-only");
  const row = await requireWizard(db, actor, wizardId);
  // A redesign builds on its Site (src/wizard/redesign.ts), not a new one: there is no such New Site to build.
  if (row.siteId) throw new WorkspaceError("wizard-not-found");
  const direction = await directionOf(db, wizardId, directionId);
  const fields = checkedSiteFields(input);
  const storage = options.storage ?? mediaStorage();
  // The Artist's id is known before the transaction, so the photos' files can be stored under it first.
  const artistId = row.artistId ?? randomUUID();

  const { stored, discardAll } = await storeWizardPhotos(db, storage, wizardId, artistId);

  let built: { site: { id: string; name: string; subdomain: string }; sessionId: string };
  try {
    built = await db.transaction(async (tx) => {
      await lockWizard(tx, wizardId);
      // Pressed twice, or deleted meanwhile: the second finds no wizard.
      const [latest] = await tx.select().from(siteWizards).where(eq(siteWizards.id, wizardId));
      if (!latest) throw new WorkspaceError("wizard-not-found");
      if (!row.artistId) await tx.insert(artists).values({ id: artistId, workspaceId: actor.workspaceId, name: row.newArtistName ?? "" });
      const site = await insertSite(tx, actor.workspaceId, artistId, fields, {
        createdBy: actor.id,
        wireframes: { site: direction.siteWireframe, pages: direction.pages.map((p) => ({ kind: p.kind as PageKind, wireframe: p.wireframe })) },
        customCss: direction.css,
        publish: false,
      });
      const photoIds = stored.map((s) => s.files.id);
      if (stored.length) {
        // Alt text is left to the Designer: a Page showing a photo can't be published until it has some.
        await tx.insert(media).values(stored.map((s) => newMediaRow(artistId, s.files, s.filename, { altText: null, uploadedBy: actor.id })));
      }
      // A new Artist's profile starts with the photos as its hero images, as the directions' previews showed them: nothing of
      // theirs is live yet. An existing Artist's profile is live on their Sites, so the photos only join the media library.
      if (!row.artistId) await tx.insert(artistProfiles).values({ artistId, genre: latest.genre, heroImages: photoIds });
      // Its look is refined from here, as the Site now is (the directions went with the wizard).
      const [session] = await tx
        .insert(designSessions)
        .values({ siteId: site.id, createdBy: actor.id, brief: latest.brief || `Direction ${direction.number}: ${direction.name}`, builtAt: new Date(), refinesSite: true })
        .returning({ id: designSessions.id });
      await tx.delete(siteWizards).where(eq(siteWizards.id, wizardId));
      return { site, sessionId: session.id };
    });
  } catch (error) {
    await discardAll();
    throw error;
  }

  log.info("wizard.built", { wizardId, siteId: built.site.id, artistId, newArtist: row.artistId === null, directionId, photos: stored.length, siteWireframe: direction.siteWireframe });
  await syncBillingAfterChange(db, actor.workspaceId, options.gateway);
  // The wizard's own files (photos, inspiration images) go last: the Site is built whether or not this works.
  await storage.deleteFolder(wizardId).catch((error: unknown) => log.error("wizard.files_not_deleted", error, { wizardId }));
  if (options.check) await checkDesign(db, built.site.id, built.sessionId, options.check);
  return { siteId: built.site.id, sessionId: built.sessionId, artistId };
}

/**
 * A Designer asks the Workspace's owners to build a direction: each is
 * emailed a link to the wizard's Design directions, to look at them, then
 * Build one, which shows the price first. Once an hour per wizard at most. Returns how many
 * owners were emailed.
 */
export async function askOwnersToBuild(db: Db, mailer: Mailer, actor: Actor & { name: string }, wizardId: string, directionId: string, input: { link: string; now?: Date }) {
  const row = await requireWizard(db, actor, wizardId);
  await directionOf(db, wizardId, directionId);
  const now = input.now ?? new Date();
  const owners = await db.transaction(async (tx) => {
    await lockWizard(tx, wizardId);
    const [asked] = await tx.select({ at: siteWizards.buildAskedAt }).from(siteWizards).where(eq(siteWizards.id, wizardId));
    if (asked?.at && now.getTime() - asked.at.getTime() < BUILD_ASK_AGAIN_AFTER_MS) throw new WorkspaceError("wizard-build-asked-recently");
    await tx.update(siteWizards).set({ buildAskedAt: now }).where(eq(siteWizards.id, wizardId));
    return tx.select({ email: staff.email }).from(staff).where(and(eq(staff.workspaceId, actor.workspaceId), eq(staff.isOwner, true)));
  });
  const [workspace] = await db.select({ name: workspaces.name }).from(workspaces).where(eq(workspaces.id, actor.workspaceId));
  const artistName = await artistNameOf(db, row);
  for (const owner of owners) {
    await mailer.send({ kind: "wizard-build-ask", to: owner.email, staffName: actor.name, artistName, workspaceName: workspace.name, link: input.link });
  }
  log.info("wizard.build_asked", { wizardId, directionId, owners: owners.length });
  return owners.length;
}
