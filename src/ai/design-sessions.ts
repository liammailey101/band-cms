import { and, asc, count, desc, eq, gte, inArray } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WORKSPACE_ERROR_MESSAGES, WorkspaceError } from "../admin/workspace-error";
import { componentRegistry } from "../components/registry";
import type { Db } from "../db/client";
import { designBriefImages, designDirections, designSessions, staff, type ContentType, type DirectionLook } from "../db/schema";
import { log } from "../observability/log";
import { draftPagesOnSite, FRAME_PATH, pagesWithDraftsReplacedBy, siteForDesign, type DraftedPage } from "../page-builder/page-builder";
import { PAGE_HOOK_SELECTORS } from "../sites/page-hooks";
import { BASE_TEMPLATES, componentsOf, findBaseTemplate, type TemplatePage } from "../templates/base-templates";
import { checkCustomCss, CUSTOM_CSS_MAX_LENGTH } from "../themes/custom-css";
import { FONT_LIBRARY } from "../themes/fonts";
import { addThemeVersion, CSS_ERROR_CODES } from "../themes/themes";
import { anthropicDesignModel } from "./anthropic-design-model";
import { chosenDesignModel, costEstimateUsd, type DesignContext, type DesignModel, type DesignModelAnswer } from "./design-model";
import type { MediaStorage } from "../media/storage";
import { briefImagesOf, checkBriefImages, storeBriefImages, type SentBriefImage } from "./design-brief-images";
import { answerWaitingReference, checkReferenceSites, checkScreenshots, referenceSitesOf, storeReferenceSites, type SentReferenceSite } from "./reference-sites";
import { configuredSiteCapture, type SiteCapture } from "./site-capture";
import { pictureFieldOf, withPlacedImages } from "./placed-images";
import { checkDesign, type DesignCheckRun } from "./design-checks";
import { designCustomCss } from "./design-preview";
import { standInDesignModel } from "./stand-in-design-model";
import { pauseError, requireCreatorBought, stepAllowance } from "./creator-purchase";
import { aiPausedForSession, aiPausedForSite, recordAiCall } from "../platform/ai-spend";
import { devMailer } from "../email/dev-mailer";

/**
 * The AI site creator's Design sessions (CONTEXT.md: Design session). A
 * Designer's Design brief gets three Design directions, each a Base template
 * with the Site's whole look as CSS for it (ADR 0011), previewed by private
 * link. The Designer may ask for mixes of them, then has the Site built from
 * one: its Pages as Drafts and its CSS in an unpublished Theme version.
 * Nothing goes live until the Designer publishes. Only those who may design
 * the Site may use it.
 */

export const DESIGN_BRIEF_MAX_LENGTH = 4000;
export const MIX_REQUEST_MAX_LENGTH = 1000;
/** How many directions the creator offers for a brief. */
export const DIRECTIONS_OFFERED = 3;
/**
 * Briefs a Site may send in a day, and mixes a session may ask for: a safety
 * cap on the model bill (ADR 0010) until the creator's charge and fair-use
 * allowance (#215) replace it.
 */
export const DESIGN_BRIEFS_PER_DAY = 5;
export const MIXES_PER_SESSION = 3;

/** The creator's model from the environment, or null when AI is not set up (src/ai/design-model.ts). */
export function configuredDesignModel(env: Record<string, string | undefined> = process.env): DesignModel | null {
  const chosen = chosenDesignModel(env);
  if (!chosen) return null;
  return chosen.kind === "stand-in" ? standInDesignModel() : anthropicDesignModel(chosen.model);
}

/** The published class names and page hooks, one a line, as the Look screen's Edit the CSS page lists them. */
export function classNameReference() {
  return [
    ...PAGE_HOOK_SELECTORS.map((hook) => `${hook.selector}: ${hook.description}`),
    ".bc-button: Any button or button-style link",
    ...componentRegistry.all().flatMap((definition) => definition.classNames.map((entry) => `${entry.selector}: ${definition.name}: ${entry.description}`)),
  ].join("\n");
}

/** Fonts Band CMS downloads for a Site when its CSS names them (src/themes/tokens.ts fontsNamedIn). */
const DOWNLOADED_FONTS = FONT_LIBRARY.filter((font) => !font.installed).map((font) => font.family);

type Checked = { ok: true; look: DirectionLook } | { ok: false; problem: string };

/** Why the Site's CSS checks refused some CSS, in words the model can act on. */
export function cssProblem(refused: Extract<ReturnType<typeof checkCustomCss>, { ok: false }>) {
  const line = refused.line === undefined ? "" : ` (near line ${refused.line})`;
  return `${WORKSPACE_ERROR_MESSAGES[CSS_ERROR_CODES[refused.reason]]}${line}`;
}

/** Check a look as a Site's custom CSS is checked; what was wrong is said in words the model can act on. */
function checkLook(answer: DirectionLook, usable: ReadonlySet<string>): Checked {
  const template = findBaseTemplate(answer.templateId);
  if (!template)
    return {
      ok: false,
      problem: `"${answer.templateId}" is not a Base template id. Use one of: ${BASE_TEMPLATES.map((t) => t.id).join(", ")}.`,
    };
  const checked = checkCustomCss(answer.css);
  if (!checked.ok) return { ok: false, problem: cssProblem(checked) };
  const placements = answer.placements ?? [];
  const misplaced = placements.find((p) => !usable.has(p.mediaId) || !template.pages.some((page) => page.path === p.path && page.components.some((c) => pictureFieldOf(c.type))));
  if (misplaced) {
    return {
      ok: false,
      problem: usable.has(misplaced.mediaId)
        ? `The ${template.name} template has no Page at ${misplaced.path} with a Hero banner or Image to place an image in.`
        : `${misplaced.mediaId} is not a brief image that may be used on the Site. Place only those, or none.`,
    };
  }
  if (designCustomCss(template.theme.customCss, checked.css).length > CUSTOM_CSS_MAX_LENGTH) {
    return {
      ok: false,
      problem: `With the template's own CSS, the CSS must be ${CUSTOM_CSS_MAX_LENGTH - template.theme.customCss.length - 2} characters or fewer.`,
    };
  }
  return {
    ok: true,
    look: {
      templateId: template.id,
      css: checked.css,
      summary: answer.summary.trim().slice(0, 2000),
      placements,
    },
  };
}

/** Check a set of directions: the usable ones, and what was wrong with the rest (or with how many there were). */
function checkDirections(answer: DirectionLook[], usable: ReadonlySet<string>) {
  const checked = answer.slice(0, DIRECTIONS_OFFERED).map((look) => checkLook(look, usable));
  const looks = checked.flatMap((c) => (c.ok ? [c.look] : []));
  const problems = checked.flatMap((c, i) => (c.ok ? [] : [`Direction ${i + 1}: ${c.problem}`]));
  if (answer.length !== DIRECTIONS_OFFERED) problems.unshift(`Give exactly ${DIRECTIONS_OFFERED} directions, not ${answer.length}.`);
  return { looks, problem: problems.join(" ") || null };
}

/** Ask the model, logging what the call used and cost under the Design session, and keeping it for AI spend. */
export async function askLogged<T>(db: Db, designSessionId: string, model: DesignModel, call: () => Promise<DesignModelAnswer<T>>) {
  // Every call, retries and fix-ups too: a pause stops work already running (#277).
  if (await aiPausedForSession(db, designSessionId)) throw new WorkspaceError("ai-paused");
  const started = performance.now();
  const answer = await call();
  const { usage } = answer;
  log.info("design.model_called", {
    designSessionId,
    model: usage?.model ?? model.name,
    outcome: answer.ok ? "answered" : answer.reason,
    // Token counts, named so the log's secret filter (which hides any field named like "token") lets them through.
    usedInput: usage?.inputTokens ?? 0,
    usedOutput: usage?.outputTokens ?? 0,
    usedCacheRead: usage?.cacheReadTokens ?? 0,
    usedCacheWrite: usage?.cacheWriteTokens ?? 0,
    costEstimateUsd: usage ? costEstimateUsd(usage) : null,
    durationMs: Math.round(performance.now() - started),
  });
  // Kept for AI spend (#277), which checks the monthly budget.
  if (usage) await recordAiCall(db, designSessionId, usage, { mailer: devMailer() });
  return answer;
}

/** What every request about this Site and brief tells the model. */
export function contextFor(site: { artistName: string; name: string }, brief: string, material: BriefMaterial): DesignContext {
  return {
    ...material,
    artistName: site.artistName,
    siteName: site.name,
    brief,
    templates: BASE_TEMPLATES.map(({ id, name, description }) => ({
      id,
      name,
      description,
    })),
    classNames: classNameReference(),
    fonts: DOWNLOADED_FONTS,
  };
}

/** The pictures a brief carries: its images and its reference sites' screenshots. */
export type BriefMaterial = Pick<DesignContext, "images" | "references">;

/** A session's brief images and reference sites, read from where they are kept. */
export async function briefMaterialOf(db: Db, sessionId: string, storage?: MediaStorage): Promise<BriefMaterial> {
  const [images, references] = await Promise.all([briefImagesOf(db, sessionId, storage), referenceSitesOf(db, sessionId, storage)]);
  return { images, references };
}

/** Media ids of the brief images that may be placed on the Site. */
export function usableImages(context: Pick<DesignContext, "images">): ReadonlySet<string> {
  return new Set(context.images.flatMap((image) => (image.mediaId ? [image.mediaId] : [])));
}

/**
 * Start a Design session from a text Design brief and ask the model for
 * three Design directions. An answer with an unusable direction is sent back
 * once with what was wrong; the usable directions are kept. Returns the
 * session's id; whether directions came back is on the session.
 */
export async function startDesignSession(
  db: Db,
  actor: Actor,
  siteId: string,
  input: { brief: string; images?: SentBriefImage[]; references?: SentReferenceSite[] },
  model: DesignModel | null,
  options: { storage?: MediaStorage; capture?: SiteCapture } = {},
) {
  const site = await siteForDesign(db, actor, siteId);
  if (!model) throw new WorkspaceError("ai-not-set-up");
  await requireAiRunning(db, siteId);
  const brief = input.brief.trim();
  if (!brief) throw new WorkspaceError("brief-missing", "brief");
  if (brief.length > DESIGN_BRIEF_MAX_LENGTH) throw new WorkspaceError("brief-too-long", "brief");
  const images = await checkBriefImages(input.images ?? []);
  const references = await checkReferenceSites(input.references ?? []);
  const since = new Date(Date.now() - 24 * 3600_000);
  const [{ sent }] = await db
    .select({ sent: count() })
    .from(designSessions)
    .where(and(eq(designSessions.siteId, siteId), gte(designSessions.createdAt, since), eq(designSessions.refinesSite, false)));
  if (sent >= DESIGN_BRIEFS_PER_DAY) throw new WorkspaceError("design-briefs-used-up");
  await requireCreatorBought(db, siteId, new Date());

  const [session] = await db.insert(designSessions).values({ siteId, createdBy: actor.id, brief }).returning({ id: designSessions.id });
  log.info("design.session_started", {
    designSessionId: session.id,
    artistId: site.artistId,
    siteId,
    model: model.name,
    images: images.length,
    referenceSites: references.length,
  });
  try {
    await storeBriefImages(db, session.id, images, options.storage);
  } catch (error) {
    // A brief whose images could not be kept was not sent: it goes, and does not count toward the day's briefs.
    await db.delete(designSessions).where(eq(designSessions.id, session.id));
    if (error instanceof WorkspaceError && error.field === "file") throw new WorkspaceError(error.code, "images");
    throw error;
  }
  let waiting: number;
  try {
    waiting = await storeReferenceSites(db, session.id, references, options.capture ?? configuredSiteCapture(), options.storage);
  } catch (error) {
    await db.update(designSessions).set({ failure: "failed" }).where(eq(designSessions.id, session.id));
    throw error;
  }
  // A reference site Band CMS couldn't open waits for the Designer's screenshots (or their say-so to carry on) first.
  if (waiting > 0) return session.id;
  try {
    await offerDirections(db, session.id, model, contextFor(site, brief, await briefMaterialOf(db, session.id, options.storage)));
  } catch (error) {
    // Whatever went wrong, the session says so rather than looking unfinished.
    await db.update(designSessions).set({ failure: "failed" }).where(eq(designSessions.id, session.id));
    throw error;
  }
  return session.id;
}

/**
 * The Designer's answer for a reference site Band CMS couldn't open:
 * screenshots of it, or carry on without it. Once none waits, the brief goes
 * to the model for its three directions.
 */
export async function answerReferenceSite(
  db: Db,
  actor: Actor,
  siteId: string,
  sessionId: string,
  number: number,
  answer: { screenshots: File[] } | "leave-out",
  model: DesignModel | null,
  options: { storage?: MediaStorage } = {},
) {
  const { site, session, directions } = await sessionForDesign(db, actor, siteId, sessionId);
  if (!model) throw new WorkspaceError("ai-not-set-up");
  await requireAiRunning(db, siteId);
  if (directions.length > 0 || session.failure) throw new WorkspaceError("reference-not-waiting");
  const checked = answer === "leave-out" ? "leave-out" : { screenshots: await checkScreenshots(answer.screenshots).catch(onField(`reference${number}`)) };
  // Only the answer that leaves none waiting sends the brief.
  const waiting = await answerWaitingReference(db, session.id, number, checked, options.storage);
  log.info("design.reference_answered", { designSessionId: session.id, answer: answer === "leave-out" ? "left-out" : "uploaded", waiting });
  if (waiting > 0) return;
  try {
    await offerDirections(db, session.id, model, contextFor(site, session.brief, await briefMaterialOf(db, session.id, options.storage)));
  } catch (error) {
    await db.update(designSessions).set({ failure: "failed" }).where(eq(designSessions.id, session.id));
    throw error;
  }
}

/** A refusal moved to the form field it belongs to. */
const onField = (field: string) => (error: unknown) => {
  throw error instanceof WorkspaceError ? new WorkspaceError(error.code, field, error.detail) : error;
};

async function offerDirections(db: Db, sessionId: string, model: DesignModel, context: DesignContext) {
  let answer = await askLogged(db, sessionId, model, () => model.directions(context));
  const usable = usableImages(context);
  let checked = answer.ok ? checkDirections(answer.answer, usable) : null;
  if (answer.ok && checked?.problem) {
    log.info("design.answer_refused", {
      designSessionId: sessionId,
      problem: checked.problem,
    });
    const retry = { answer: answer.answer, problem: checked.problem };
    const second = await askLogged(db, sessionId, model, () => model.directions({ ...context, retry }));
    const rechecked = second.ok ? checkDirections(second.answer, usable) : null;
    // Keep whichever answer gave more usable directions.
    if (rechecked && rechecked.looks.length >= checked.looks.length) [answer, checked] = [second, rechecked];
  }

  if (checked && checked.looks.length > 0) {
    await db.insert(designDirections).values(checked.looks.map((look, i) => ({ sessionId, number: i + 1, ...look })));
    log.info("design.directions_offered", {
      designSessionId: sessionId,
      count: checked.looks.length,
      templates: checked.looks.map((l) => l.templateId).join(","),
    });
  } else {
    const failure = !answer.ok && answer.reason === "refused" ? "refused" : "failed";
    await db.update(designSessions).set({ failure }).where(eq(designSessions.id, sessionId));
    log.warn("design.directions_failed", {
      designSessionId: sessionId,
      failure,
    });
  }
}

/** The session, on this Site, for someone who may design it. */
export async function sessionForDesign(db: Db, actor: Actor, siteId: string, sessionId: string) {
  const site = await siteForDesign(db, actor, siteId);
  if (!isUuid(sessionId)) throw new WorkspaceError("design-not-found");
  const [session] = await db
    .select()
    .from(designSessions)
    .where(and(eq(designSessions.id, sessionId), eq(designSessions.siteId, siteId)));
  if (!session) throw new WorkspaceError("design-not-found");
  const directions = await db.select().from(designDirections).where(eq(designDirections.sessionId, sessionId)).orderBy(asc(designDirections.number));
  return { site, session, directions };
}

/**
 * Ask for a new direction mixing those offered, as the Designer describes
 * ("the fonts of 2 with the colours of 1"). An unusable answer is sent back
 * once. Returns the new direction's number, or null if none came back.
 */
export async function mixDirections(db: Db, actor: Actor, siteId: string, sessionId: string, input: { instruction: string }, model: DesignModel | null) {
  const { site, session, directions } = await sessionForDesign(db, actor, siteId, sessionId);
  if (!model) throw new WorkspaceError("ai-not-set-up");
  await requireAiRunning(db, siteId);
  if (directions.length === 0) throw new WorkspaceError("design-not-found");
  const instruction = input.instruction.trim();
  if (!instruction) throw new WorkspaceError("mix-missing", "instruction");
  if (instruction.length > MIX_REQUEST_MAX_LENGTH) throw new WorkspaceError("mix-too-long", "instruction");
  if (directions.filter((d) => d.mixRequest !== null).length >= MIXES_PER_SESSION) throw new WorkspaceError("mixes-used-up");

  const request = {
    ...contextFor(site, session.brief, await briefMaterialOf(db, session.id)),
    offered: directions.map(({ number, templateId, css, summary, placements }) => ({ number, templateId, css, summary, placements })),
    instruction,
  };
  let look: DirectionLook | null = null;
  let failure: "refused" | "failed" = "failed";
  try {
    let answer = await askLogged(db, session.id, model, () => model.mix(request));
    let checked: Checked | null = answer.ok ? checkLook(answer.answer, usableImages(request)) : null;
    if (answer.ok && checked && !checked.ok) {
      log.info("design.answer_refused", {
        designSessionId: session.id,
        problem: checked.problem,
      });
      const retry = { answer: answer.answer, problem: checked.problem };
      answer = await askLogged(db, session.id, model, () => model.mix({ ...request, retry }));
      checked = answer.ok ? checkLook(answer.answer, usableImages(request)) : null;
    }
    if (checked?.ok) look = checked.look;
    else if (!answer.ok) failure = answer.reason;
  } catch (error) {
    log.warn("design.mix_failed", {
      designSessionId: session.id,
      failure: "failed",
      errorName: error instanceof Error ? error.name : "unknown",
    });
    return null;
  }
  if (!look) {
    log.warn("design.mix_failed", { designSessionId: session.id, failure });
    return null;
  }
  const chosen = look;
  // Numbered and counted under a lock, so two mixes at once can't pass the cap or share a number.
  const number = await db.transaction(async (tx) => {
    await tx.select({ id: designSessions.id }).from(designSessions).where(eq(designSessions.id, session.id)).for("update");
    const now = await tx
      .select({
        number: designDirections.number,
        mixRequest: designDirections.mixRequest,
      })
      .from(designDirections)
      .where(eq(designDirections.sessionId, session.id));
    if (now.filter((d) => d.mixRequest !== null).length >= MIXES_PER_SESSION) throw new WorkspaceError("mixes-used-up");
    const next = Math.max(...now.map((d) => d.number)) + 1;
    await tx.insert(designDirections).values({
      sessionId: session.id,
      number: next,
      ...chosen,
      mixRequest: instruction,
    });
    return next;
  });
  log.info("design.direction_mixed", {
    designSessionId: session.id,
    number,
    templateId: chosen.templateId,
  });
  return number;
}

/** A template's Pages, Site frame and main Detail layouts, as the Site's Drafts will hold them. */
function templateDrafts(templateId: string, siteName: string, placements: DirectionLook["placements"] = []) {
  const template = findBaseTemplate(templateId);
  if (!template) throw new WorkspaceError("design-not-found");
  const drafted = (page: TemplatePage, kind: DraftedPage, title = page.title) => ({
    ...kind,
    path: page.path,
    title,
    components: withPlacedImages(
      componentsOf(page.components),
      placements.filter((p) => kind.kind === "page" && p.path === page.path).map((p) => p.mediaId),
    ),
  });
  return {
    template,
    pages: [
      ...template.pages.map((page) => drafted(page, { kind: "page" }, page.path === "/" ? siteName : page.title)),
      drafted({ path: FRAME_PATH, title: "Site frame", components: template.frame }, { kind: "frame" }),
      ...(Object.entries(template.detailLayouts) as [ContentType, TemplatePage][]).map(([detailOf, layout]) => drafted(layout, { kind: "detail", detailOf })),
    ],
  };
}

/** The direction to build and the Pages it would give the Site's Drafts. */
async function directionToBuild(db: Db, actor: Actor, siteId: string, sessionId: string, directionId: string) {
  const { site, session, directions } = await sessionForDesign(db, actor, siteId, sessionId);
  const direction = directions.find((d) => d.id === directionId);
  if (!direction) throw new WorkspaceError("design-not-found");
  const placedRows = await db.select({ mediaId: designBriefImages.mediaId }).from(designBriefImages).where(eq(designBriefImages.sessionId, session.id));
  const stillUsable = new Set(placedRows.flatMap((r) => (r.mediaId ? [r.mediaId] : [])));
  return {
    session,
    direction,
    // Only images still in the media library are placed: one deleted since is left out.
    ...templateDrafts(direction.templateId, site.name, direction.placements.filter((p) => stillUsable.has(p.mediaId))),
  };
}

/** Titles of the Site's Pages whose unpublished changes building this direction would replace, to ask first. */
export async function draftsReplacedByBuilding(db: Db, actor: Actor, siteId: string, sessionId: string, directionId: string) {
  const { pages } = await directionToBuild(db, actor, siteId, sessionId, directionId);
  return pagesWithDraftsReplacedBy(db, actor, siteId, pages);
}

/**
 * Build the Site from a Design direction: the direction's Base template's
 * Pages, Site frame and Detail layouts go into the Site's Drafts (new Pages
 * unpublished), and its look into a new, unpublished Theme version with the
 * template's tokens and the direction's CSS after the template's own. Live
 * Pages and the live Theme are untouched until the Designer publishes.
 * Unpublished changes already on a Page are replaced only with
 * `replaceDrafts`; without it nothing is built and those Pages are named.
 * All of it happens or none of it does.
 */
export async function buildFromDirection(db: Db, actor: Actor, siteId: string, sessionId: string, directionId: string, { replaceDrafts, check }: { replaceDrafts: boolean; check?: DesignCheckRun }) {
  const { session, direction, template, pages } = await directionToBuild(db, actor, siteId, sessionId, directionId);
  // Building is what the £149 pays for (#215).
  await requireCreatorBought(db, siteId, new Date());
  const built = await db.transaction(async (tx) => {
    const inTx = tx as unknown as Db;
    const drafts = await draftPagesOnSite(inTx, actor, siteId, pages, {
      replaceDrafts,
    });
    if ("draftsInTheWay" in drafts) return drafts;
    const themeVersion = await addThemeVersion(inTx, actor, siteId, {
      tokens: template.theme.tokens,
      customCss: designCustomCss(template.theme.customCss, direction.css),
    });
    await tx.update(designSessions).set({ builtDirectionId: direction.id, builtAt: new Date() }).where(eq(designSessions.id, session.id));
    return { ...drafts, themeVersion };
  });
  if ("draftsInTheWay" in built) return built;
  log.info("design.direction_built", {
    designSessionId: session.id,
    number: direction.number,
    templateId: template.id,
    ...built,
  });
  // The built Site is checked for accessibility like each step after it (#213); what fails is listed on the refining screen.
  if (check) await checkDesign(db, siteId, session.id, check);
  return built;
}

export type DesignDirectionSummary = {
  id: string;
  number: number;
  templateId: string;
  templateName: string | null;
  summary: string;
  css: string;
  mixRequest: string | null;
};

export type DesignSessionSummary = {
  id: string;
  brief: string;
  directions: DesignDirectionSummary[];
  failure: "refused" | "failed" | null;
  builtDirectionId: string | null;
  builtAt: Date | null;
  /** Refines the Site as it is, with no brief or directions (#216). */
  refinesSite: boolean;
  mixesLeft: number;
  createdAt: Date;
  createdBy: string | null;
};

/** What a session that refines the Site as it is keeps as its brief. */
export const REFINE_SITE_BRIEF = "Refine the Site as it is.";

/**
 * Start refining the Site as it already is, with no brief or directions:
 * for a Site on the Pro Plan, whose monthly steps may be used whether or not
 * the creator built it (#216). Each step then works on the Site's Drafts as
 * usual. A Site keeps one such session: asking again goes back to it.
 * Returns the session's id.
 */
export async function startRefiningSite(db: Db, actor: Actor, siteId: string, options: { now?: Date } = {}) {
  const site = await siteForDesign(db, actor, siteId);
  const allowance = await stepAllowance(db, siteId, options.now ?? new Date());
  if (!allowance.pro && !allowance.packs && !allowance.free?.left) throw new WorkspaceError(allowance.free ? "free-steps-used-up" : "refine-needs-steps");
  if (allowance.paused) throw pauseError(allowance.paused);
  return siteRefineSession(db, actor, site);
}

/**
 * The Site's one session for refining it as it is: the Look screen's preview
 * and Design check run in it too (#298). Made the first time it is needed.
 */
export async function siteRefineSession(db: Db, actor: Actor, site: { id: string; artistId: string }) {
  const [open] = await db.select({ id: designSessions.id }).from(designSessions).where(and(eq(designSessions.siteId, site.id), eq(designSessions.refinesSite, true))).limit(1);
  if (open) return open.id;
  const [session] = await db.insert(designSessions).values({ siteId: site.id, createdBy: actor.id, brief: REFINE_SITE_BRIEF, refinesSite: true }).returning({ id: designSessions.id });
  log.info("design.refine_started", { designSessionId: session.id, siteId: site.id, artistId: site.artistId });
  return session.id;
}

/** A Site's Design sessions for its Designers, newest first, with their directions. */
export async function designSessionsFor(db: Db, actor: Actor, siteId: string, options: { limit?: number } = {}) {
  const site = await siteForDesign(db, actor, siteId);
  const rows = await db
    .select({
      id: designSessions.id,
      brief: designSessions.brief,
      failure: designSessions.failure,
      builtDirectionId: designSessions.builtDirectionId,
      builtAt: designSessions.builtAt,
      refinesSite: designSessions.refinesSite,
      createdAt: designSessions.createdAt,
      createdBy: staff.name,
    })
    .from(designSessions)
    .leftJoin(staff, eq(designSessions.createdBy, staff.id))
    .where(eq(designSessions.siteId, siteId))
    .orderBy(desc(designSessions.createdAt), desc(designSessions.id))
    .limit(options.limit ?? 10);
  const directions = rows.length
    ? await db
        .select()
        .from(designDirections)
        .where(
          inArray(
            designDirections.sessionId,
            rows.map((r) => r.id),
          ),
        )
        .orderBy(asc(designDirections.number))
    : [];
  const sessions: DesignSessionSummary[] = rows.map((row) => {
    const own = directions.filter((d) => d.sessionId === row.id);
    return {
      ...row,
      failure: row.failure === "refused" || row.failure === "failed" ? row.failure : null,
      directions: own.map((d) => ({
        id: d.id,
        number: d.number,
        templateId: d.templateId,
        templateName: findBaseTemplate(d.templateId)?.name ?? null,
        summary: d.summary,
        css: d.css,
        mixRequest: d.mixRequest,
      })),
      mixesLeft: Math.max(0, MIXES_PER_SESSION - own.filter((d) => d.mixRequest !== null).length),
    };
  });
  return { site, sessions };
}

/** Refused while Band CMS has paused the AI site creator for this Workspace or everyone (#277). */
async function requireAiRunning(db: Db, siteId: string) {
  if (await aiPausedForSite(db, siteId)) throw new WorkspaceError("ai-paused");
}
