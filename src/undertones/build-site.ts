import { readFile } from "node:fs/promises";
import { redirectsForDesign, saveSiteRedirects } from "../sites/site-redirects";
import path from "node:path";
import { isDeepStrictEqual } from "node:util";
import { and, eq } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import { editableArtistProfile, saveArtistProfile } from "../content/artist-profile";
import type { Db } from "../db/client";
import { media } from "../db/schema";
import { updateMedia, uploadMedia } from "../media/media";
import type { MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import {
  addComponent,
  createDetailLayout,
  createPage,
  editablePage,
  listSitePages,
  moveComponent,
  openSiteFrame,
  placedComponents,
  publishPage,
  removeComponent,
  siteForDesign,
  updateComponent,
  updatePageSettings,
} from "../page-builder/page-builder";
import { componentRegistry } from "../components/registry";
import { textFromBlocks } from "../components/rich-text-format";
import { settingsToForm } from "../components/settings";
import { PAGE_CONTENT_TYPE } from "../components/page-tree";
import { publishTheme, saveCustomCss, saveTheme, themeForDesign } from "../themes/themes";
import { tokensToForm } from "../themes/tokens";
import {
  UNDERTONES_CSS,
  UNDERTONES_FRAME,
  UNDERTONES_REDIRECTS,
  UNDERTONES_TOKENS,
  undertonesHome,
  undertonesLayouts,
  undertonesPages,
  type ComponentSpec,
  type LayoutSpec,
  type PageSpec,
} from "./site-design";

/**
 * Builds the Undertones Site's design (issues #85, #82) into a Band CMS
 * Site: its images in the media library, the logo on the Artist profile, the
 * Theme, the Site frame and the home Page. Everything goes through the admin's own
 * services, with their checks. Safe to run again: what already matches is
 * left alone, so a second run changes nothing. It defines the design: a run
 * puts back the Theme, Site frame and home Page it builds (keeping only the
 * announcement Editors write), and stops if the frame or home Page has
 * unpublished changes.
 */

export const ASSETS_DIR = path.join(process.cwd(), "src/undertones/assets");

/** The old site's images, by file name, with what the media library says about them. */
export const UNDERTONES_IMAGES = {
  logo: { file: "logo.png", title: "The Undertones logo", altText: "The Undertones", decorative: false },
  banner: { file: "banner.jpg", title: "Page banner", altText: "", decorative: true },
  homeHero: { file: "home-hero.jpg", title: "Home page hero", altText: "", decorative: true },
} as const;
type ImageName = keyof typeof UNDERTONES_IMAGES;

export type BuildOptions = { storage?: MediaStorage; assetsDir?: string };
export type BuildReport = { images: Record<ImageName, string>; changed: string[] };

export async function buildUndertonesSite(db: Db, actor: Actor, siteId: string, options: BuildOptions = {}): Promise<BuildReport> {
  const site = await siteForDesign(db, actor, siteId);
  const changed: string[] = [];
  const images = {} as Record<ImageName, string>;
  for (const name of Object.keys(UNDERTONES_IMAGES) as ImageName[]) {
    const { id, added } = await ensureImage(db, actor, site.artistId, name, options);
    images[name] = id;
    if (added) changed.push(`image ${UNDERTONES_IMAGES[name].file}`);
  }
  if (await ensureLogo(db, actor, site.artistId, images.logo)) changed.push("profile logo");
  if (await ensureTheme(db, actor, siteId)) changed.push("Theme");
  if (await ensureFrame(db, actor, siteId)) changed.push("Site frame");
  if (await ensureHome(db, actor, siteId, images)) changed.push("home Page");
  for (const spec of undertonesPages(images)) if (await ensureInnerPage(db, actor, siteId, spec)) changed.push(`Page ${spec.path}`);
  for (const spec of undertonesLayouts(images)) if (await ensureLayout(db, actor, siteId, spec)) changed.push(`Detail layout ${spec.pattern}`);
  if (await ensureRedirects(db, actor, siteId)) changed.push("redirects");
  log.info("undertones.site_built", { artistId: site.artistId, siteId, changed: changed.length });
  return { images, changed };
}

/** The image in the Artist's media library, found by its title, else uploaded and described. */
async function ensureImage(db: Db, actor: Actor, artistId: string, name: ImageName, options: BuildOptions) {
  const image = UNDERTONES_IMAGES[name];
  const [found] = await db
    .select({ id: media.id })
    .from(media)
    .where(and(eq(media.artistId, artistId), eq(media.title, image.title)));
  if (found) return { id: found.id, added: false };
  const bytes = await readFile(path.join(options.assetsDir ?? ASSETS_DIR, image.file));
  const item = await uploadMedia(db, actor, artistId, new File([bytes], image.file), { storage: options.storage });
  await updateMedia(db, actor, artistId, item.id, {
    title: image.title,
    altText: image.altText,
    decorative: image.decorative,
    // Photos need a tag before they can be shown (#121).
    tags: { names: ["site design"], createSimilar: true },
  });
  return { id: item.id, added: true };
}

async function ensureLogo(db: Db, actor: Actor, artistId: string, logo: string) {
  const profile = await editableArtistProfile(db, actor, artistId);
  if (profile.logo) return false;
  await saveArtistProfile(db, actor, artistId, {
    shortBio: profile.shortBio,
    longBio: textFromBlocks(profile.longBio),
    genre: profile.genre,
    logo,
    heroImages: profile.heroImages,
    socialLinks: profile.socialLinks.map((l) => l.url).join("\n"),
    supporterLinks: profile.supporterLinks.map((l) => `${l.label} | ${l.url}`).join("\n"),
    pressPhotos: profile.pressPhotos,
    techRider: profile.techRider ?? "",
    bookingName: profile.booking.name,
    bookingEmail: profile.booking.email,
    bookingPhone: profile.booking.phone,
  });
  return true;
}

async function ensureTheme(db: Db, actor: Actor, siteId: string) {
  const tokens = await saveTheme(db, actor, siteId, formOf(tokensToForm(UNDERTONES_TOKENS)));
  const css = await saveCustomCss(db, actor, siteId, formOf({ customCss: UNDERTONES_CSS }));
  const theme = await themeForDesign(db, actor, siteId);
  if (!theme.hasUnpublished) return tokens !== null || css !== null;
  await publishTheme(db, actor, siteId, String(theme.versions[0].number));
  return true;
}

/** The announcement is the Editors' to write: a run keeps what the bar says now. */
const EDITORS_ANNOUNCEMENT = ["message", "linkLabel", "link"] as const;

/** Components as saving them makes them: settings not given take the Component's defaults, text is trimmed. */
function asSaved(specs: ComponentSpec[]): ComponentSpec[] {
  return specs.map(({ type, props, slots }) => {
    if (type === PAGE_CONTENT_TYPE) return { type, props };
    const definition = componentRegistry.get(type)!;
    const saved = definition.schema.parse({ ...definition.defaults, ...props }) as Record<string, unknown>;
    if (!definition.container) return { type, props: saved };
    // A layout Component holds its slots' contents, each slot empty unless given.
    return { type, props: saved, slots: Array.from({ length: definition.container.slots(saved) }, (_, k) => asSaved(slots?.[k] ?? [])) };
  });
}

/** A Page's Components as the build describes them: the top level in order, each layout Component with its slots' contents. */
function componentTree(draft: Parameters<typeof placedComponents>[0]): ComponentSpec[] {
  const placed = placedComponents(draft);
  // The Site frame's page content holds the Page shown in it, not Components of the frame's own.
  const slotsOf = (type: string, props: Record<string, unknown>) => {
    const definition = type === PAGE_CONTENT_TYPE ? undefined : componentRegistry.get(type);
    if (!definition?.container) return 0;
    const parsed = definition.schema.safeParse(props);
    return parsed.success ? definition.container.slots(parsed.data) : 1;
  };
  // Where each shows, as the Page shows it: on the Page itself when its holder is no layout Component, and in the last slot when its own is gone.
  const shownAt = placed.map((c) => {
    const holder = c.parent === null ? 0 : slotsOf(placed[c.parent].type, placed[c.parent].props);
    return holder === 0 ? { parent: null, slot: 0 } : { parent: c.parent, slot: Math.min(c.slot, holder - 1) };
  });
  const inside = (parent: number | null, slot: number): ComponentSpec[] =>
    placed.flatMap((c, i) => {
      if (shownAt[i].parent !== parent || shownAt[i].slot !== slot) return [];
      const count = slotsOf(c.type, c.props);
      if (count === 0) return [{ type: c.type, props: c.props }];
      return [{ type: c.type, props: c.props, slots: Array.from({ length: count }, (_, k) => inside(i, k)) }];
    });
  return inside(null, 0);
}

/** Adds a Component with its settings, and the contents of its slots, returning its id. */
async function addSpec(db: Db, actor: Actor, pageId: string, { type, props, slots }: ComponentSpec, into?: { parent: string; slot: number }) {
  const id = await addComponent(db, actor, pageId, type, into ? { into } : {});
  await updateComponent(db, actor, pageId, id, formOf(settingsToForm(componentRegistry.get(type)!, props)));
  for (const [slot, contents] of (slots ?? []).entries()) {
    for (const child of contents) await addSpec(db, actor, pageId, child, { parent: id, slot });
  }
  return id;
}

/** The Site frame's Components, in order, keeping the announcement the frame has now. */
function wantedFrame(current: ComponentSpec[]): ComponentSpec[] {
  const bar = current.find((c) => c.type === "announcement-bar");
  return asSaved(
    UNDERTONES_FRAME.map(({ type, props }) =>
      type === "announcement-bar" && bar ? { type, props: { ...props, ...Object.fromEntries(EDITORS_ANNOUNCEMENT.map((k) => [k, bar.props[k]])) } } : { type, props },
    ),
  );
}

async function ensureFrame(db: Db, actor: Actor, siteId: string) {
  const { id: pageId } = await openSiteFrame(db, actor, siteId);
  return ensurePage(db, actor, pageId, "Site frame", wantedFrame);
}

/** The old site's addresses as the Site's redirects; false when it already has exactly these. */
async function ensureRedirects(db: Db, actor: Actor, siteId: string) {
  if ((await redirectsForDesign(db, actor, siteId)).redirects === UNDERTONES_REDIRECTS) return false;
  const form = new FormData();
  form.set("redirects", UNDERTONES_REDIRECTS);
  await saveSiteRedirects(db, actor, siteId, form);
  return true;
}

/** An inner Page at its old address, made if missing, with its title and Components. */
async function ensureInnerPage(db: Db, actor: Actor, siteId: string, spec: PageSpec) {
  const found = (await listSitePages(db, actor, siteId)).items.find((p) => p.path === spec.path && !p.isFrame && !p.detailOf);
  const page = found ?? (await createPage(db, actor, siteId, { title: spec.title, slug: spec.path.slice(1) }));
  return ensurePage(db, actor, page.id, `Page ${spec.path}`, () => asSaved(spec.components), {
    title: spec.title,
    path: spec.path,
    hideFromSearch: spec.hideFromSearch ?? false,
  });
}

/** A Detail layout at its old URL pattern, made if missing, with its title and Components. */
async function ensureLayout(db: Db, actor: Actor, siteId: string, spec: LayoutSpec) {
  const tag = spec.tag ?? null;
  const found = (await listSitePages(db, actor, siteId)).items.find((p) => p.detailOf === spec.contentType && (p.detailTag ?? null) === tag);
  const layout = found ?? (await createDetailLayout(db, actor, siteId, spec.contentType, { tag: spec.tag }));
  return ensurePage(db, actor, layout.id, `Detail layout ${spec.pattern}`, () => asSaved(spec.components), { title: spec.title, path: spec.pattern });
}

/** The home Page: its address is always "/". */
async function ensureHome(db: Db, actor: Actor, siteId: string, images: Record<ImageName, string>) {
  const home = (await listSitePages(db, actor, siteId)).items.find((p) => p.path === "/" && !p.isFrame && !p.detailOf);
  if (!home) throw new Error("The Site has no home Page.");
  return ensurePage(db, actor, home.id, "home Page", () => asSaved(undertonesHome(images)));
}

/**
 * Makes a Page hold exactly the Components `wanted` gives (in order, top
 * level), and the title and address `settings` gives, then publishes it;
 * false when it already did. Stops if the Page
 * has unpublished changes, which publishing would put live with ours.
 */
async function ensurePage(
  db: Db,
  actor: Actor,
  pageId: string,
  name: string,
  wantedFor: (current: ComponentSpec[]) => ComponentSpec[],
  settings?: { title: string; path: string; hideFromSearch?: boolean },
) {
  const current = await editablePage(db, actor, pageId);
  if (current.hasDraft && current.isPublished) throw new Error(`The ${name} has unpublished changes: publish or discard them in the admin, then run this again.`);
  const { draft } = current;
  const hideFromSearch = settings?.hideFromSearch ?? draft.hideFromSearch ?? false;
  const settingsChanged =
    settings !== undefined && (draft.title !== settings.title || draft.path !== settings.path || (draft.hideFromSearch ?? false) !== hideFromSearch);
  if (settings && settingsChanged) {
    await updatePageSettings(db, actor, pageId, {
      title: settings.title,
      slug: settings.path.slice(1),
      seoTitle: draft.seoTitle ?? "",
      seoDescription: draft.seoDescription ?? "",
      hideFromSearch,
    });
  }
  const placed = componentTree(current.draft);
  const wanted = wantedFor(placed);
  // Stored settings keep no key order, so compare them as values.
  const same = isDeepStrictEqual(placed, wanted);
  if (same && !settingsChanged && current.isPublished && !current.hasDraft) return false;
  if (!same) {
    for (const c of current.draft.components) if (c.type !== PAGE_CONTENT_TYPE && !c.parent) await removeComponent(db, actor, pageId, c.id);
    for (const [position, spec] of wanted.entries()) {
      // Only the Site frame has page content, and it can't be added or removed: it is moved into place.
      const id =
        spec.type === PAGE_CONTENT_TYPE
          ? (await editablePage(db, actor, pageId)).draft.components.find((c) => c.type === PAGE_CONTENT_TYPE)!.id
          : await addSpec(db, actor, pageId, spec);
      await moveComponent(db, actor, pageId, id, position);
    }
  }
  await publishPage(db, actor, pageId);
  return true;
}

function formOf(values: Record<string, string>) {
  const form = new FormData();
  for (const [name, value] of Object.entries(values)) form.set(name, value);
  return form;
}
