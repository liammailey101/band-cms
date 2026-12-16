import { and, asc, eq } from "drizzle-orm";
import { isUuid } from "../admin/uuid";
import type { ResolvedMedia } from "../components/media";
import { splitPagedPath } from "../components/paging";
import { matchUrlPattern } from "../content/url-pattern";
import type { Db } from "../db/client";
import { artists, siteWizardDirections, siteWizardPhotos, siteWizards, type ContentType } from "../db/schema";
import { asPage } from "../page-builder/page-builder";
import { withPlacedImages } from "../ai/placed-images";
import { signValue, verifySignedValue } from "../security/secrets";
import { pageHooks } from "../sites/page-hooks";
import { detailRoutesOf, previewDetailItem, type ResolvedPath } from "../sites/resolve-path";
import { withSiteFrame } from "../sites/site-frame";
import { WIREFRAME_TOKENS } from "../themes/tokens";
import { componentsOf, type ComponentSpec, type WireframePage } from "../wireframes/component-specs";
import { assembleWireframes, type PageKind } from "../wireframes/wireframes";

/**
 * Previews of a New Site wizard's Design directions (#295). A wizard has no
 * Site yet (nothing is saved until one is built), so its previews answer on
 * their own host, `preview.<platform domain>`, at `/_wizard/<token>/<path>`:
 * the direction's wireframes put together with its CSS on the greyscale
 * wireframe tokens, the Artist's live Content or Sample content, and the
 * wizard's photos in the home Page's first pictures. Links between its Pages
 * stay in the preview. Links are signed, not stored, and last a day.
 */

const PURPOSE = "wizard-preview";
export const WIZARD_PREVIEW_PREFIX = "_wizard";
/** Where the preview host serves a wizard's photos: `/_wizard-photo/<token>/<photo id>`. */
export const WIZARD_PHOTO_PREFIX = "_wizard-photo";
export const WIZARD_PREVIEW_LIFETIME_MS = 24 * 3600_000;
/** Stands in for the Site and Artist ids a wizard doesn't have yet: matches no Content, so lists show samples. */
export const NO_ID = "00000000-0000-4000-8000-000000000000";

/** The secret part of a direction's preview address, good for a day from `now`. */
export function wizardPreviewToken(directionId: string, now: Date) {
  return signValue(PURPOSE, `${directionId}~${Math.floor((now.getTime() + WIZARD_PREVIEW_LIFETIME_MS) / 1000)}`);
}

/** Where a direction's Page at `path` previews, on the preview host at `previewOrigin`. */
export function wizardPreviewAddress(previewOrigin: string, token: string, path = "/") {
  return new URL(`/${WIZARD_PREVIEW_PREFIX}/${token}${path === "/" ? "" : path}`, previewOrigin).href;
}

/** The direction a preview token names, if it is genuine and unexpired. */
export async function directionByToken(db: Db, token: string, now: Date) {
  const signed = verifySignedValue(PURPOSE, token);
  const [directionId, expires] = signed?.split("~") ?? [];
  if (!directionId || !/^\d+$/.test(expires ?? "") || !isUuid(directionId)) return null;
  if (Number(expires) * 1000 <= now.getTime()) return null;
  const [found] = await db
    .select({ direction: siteWizardDirections, artistId: siteWizards.artistId, workspaceId: siteWizards.workspaceId, artistName: artists.name, newArtistName: siteWizards.newArtistName })
    .from(siteWizardDirections)
    .innerJoin(siteWizards, eq(siteWizards.id, siteWizardDirections.wizardId))
    .leftJoin(artists, eq(artists.id, siteWizards.artistId))
    .where(eq(siteWizardDirections.id, directionId));
  return found ?? null;
}

/** A wizard photo as Components show it: decorative in a preview, served by the preview host. */
function photoMedia(token: string, photo: { id: string; filename: string }): ResolvedMedia {
  return {
    id: photo.id,
    kind: "image",
    title: photo.filename,
    alt: "",
    width: null,
    height: null,
    src: `/${WIZARD_PHOTO_PREFIX}/${token}/${photo.id}`,
    srcSet: "",
    caption: "",
    credit: "",
    focus: null,
  };
}

/** Each link to one of the direction's Pages (a setting holding its address, or a "Label | /address" line) sent to its preview instead. */
function linksInPreview(specs: ComponentSpec[], here: (path: string) => string | null): ComponentSpec[] {
  const moved = (value: unknown) => {
    if (typeof value !== "string") return value;
    const whole = here(value);
    if (whole) return whole;
    return value.replace(/(\|\s*)(\/[^\s|]*)/g, (line, bar: string, path: string) => {
      const to = here(path);
      return to ? `${bar}${to}` : line;
    });
  };
  return specs.map((spec) => ({
    ...spec,
    ...(spec.props ? { props: Object.fromEntries(Object.entries(spec.props).map(([key, value]) => [key, moved(value)])) } : {}),
    ...(spec.slots ? { slots: spec.slots.map((slot) => linksInPreview(slot, here)) } : {}),
  }));
}

type WizardPreview = { resolved: ResolvedPath; artistId: string; workspaceId: string; artistName: string };

/**
 * What a wizard preview address shows: one of the direction's Pages (also a
 * later page of its lists), or an item through one of its Detail layouts.
 * Null when the link is not genuine, has expired, or names nothing.
 */
export async function resolveWizardPreview(db: Db, segments: string[], now: Date): Promise<WizardPreview | null> {
  const [prefix, token = "", ...rest] = segments;
  if (prefix !== WIZARD_PREVIEW_PREFIX) return null;
  const found = await directionByToken(db, token, now);
  if (!found) return null;
  const { direction } = found;
  const base = `/${WIZARD_PREVIEW_PREFIX}/${token}`;
  const assembled = assembleWireframes({ site: direction.siteWireframe, pages: direction.pages.map((p) => ({ kind: p.kind as PageKind, wireframe: p.wireframe })) });
  const paths = new Set(assembled.pages.map((p) => p.path));
  const here = (path: string) => (paths.has(path) ? (path === "/" ? base : `${base}${path}`) : null);
  const artistId = found.artistId ?? NO_ID;

  const path = `/${rest.join("/")}`;
  const paged = paths.has(path) ? null : splitPagedPath(path);
  const pagePath = paths.has(path) ? path : paged && paths.has(paged.basePath) ? paged.basePath : null;
  let shown: { page: WireframePage; detail: ResolvedPath["detail"]; detailOf: ContentType | null } | null = null;
  if (pagePath) shown = { page: assembled.pages.find((p) => p.path === pagePath)!, detail: null, detailOf: null };
  else {
    for (const [contentType, layout] of Object.entries(assembled.detailLayouts) as [ContentType, WireframePage][]) {
      const match = matchUrlPattern(layout.path, path);
      if (match) {
        shown = { page: layout, detail: await previewDetailItem(db, artistId, contentType, match, now), detailOf: contentType };
        break;
      }
    }
  }
  if (!shown) return null;

  const photos = await db.select({ id: siteWizardPhotos.id, filename: siteWizardPhotos.filename }).from(siteWizardPhotos).where(eq(siteWizardPhotos.wizardId, direction.wizardId)).orderBy(asc(siteWizardPhotos.createdAt));
  const draft = (page: WireframePage, title: string, placed: string[] = []) =>
    asPage({ path: page.path, title, seoTitle: null, seoDescription: null, components: withPlacedImages(componentsOf(linksInPreview(page.components, here)), placed) });
  const isHome = pagePath === "/";
  const artistName = found.artistName ?? found.newArtistName ?? "";
  const page = draft(shown.page, isHome ? artistName || "Home" : shown.page.title, isHome ? photos.map((p) => p.id) : []);
  const frame = draft({ path: "/", title: "Site frame", components: assembled.frame }, "Site frame");
  const basePath = pagePath ? (here(pagePath) ?? base) : `${base}${path}`;
  return {
    artistId,
    artistName,
    workspaceId: found.workspaceId,
    resolved: {
      page: withSiteFrame(frame, page),
      previewNote: `Design direction ${direction.number}, "${direction.name}", from the New Site wizard, with sample content wherever the Artist has none yet. Nothing here is saved to a Site.`,
      theme: { tokens: WIREFRAME_TOKENS, customCss: direction.css },
      media: photos.map((photo) => photoMedia(token, photo)),
      isPreview: true,
      basePath,
      pageNumber: paged?.pageNumber ?? 1,
      detail: shown.detail,
      ...detailRoutesOf(Object.entries(assembled.detailLayouts).map(([detailOf, layout]) => ({ pattern: `${base}${layout.path}`, detailOf: detailOf as ContentType, detailTag: null }))),
      hooks: pageHooks(pagePath ?? shown.page.path, shown.detailOf),
      served: { kind: "wizard-preview", directionId: direction.id },
    },
  };
}

/** A wizard photo a preview shows, if the token is genuine and the photo is the wizard's. */
export async function wizardPreviewPhoto(db: Db, token: string, photoId: string, now: Date) {
  const found = await directionByToken(db, token, now);
  if (!found || !isUuid(photoId)) return null;
  const [photo] = await db
    .select({ id: siteWizardPhotos.id, contentType: siteWizardPhotos.contentType })
    .from(siteWizardPhotos)
    .where(and(eq(siteWizardPhotos.id, photoId.toLowerCase()), eq(siteWizardPhotos.wizardId, found.direction.wizardId)));
  return photo ? { wizardId: found.direction.wizardId, ...photo } : null;
}
