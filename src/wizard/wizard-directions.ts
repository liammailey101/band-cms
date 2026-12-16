import { asksFrom, asksInWords, asksOfWizard, isOpen, storeAsks } from "../ai/creator-asks";
import { and, asc, count, eq, gt, max, ne, sql } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WorkspaceError } from "../admin/workspace-error";
import { askForWizard } from "./wizard-model";
import { classNameReference, cssProblem } from "../ai/design-sessions";
import { costEstimateUsd, type DesignModel, type DesignModelAnswer, type WireframeLook, type WizardDesignContext } from "../ai/design-model";
import type { Db } from "../db/client";
import { artistProfiles, artists, siteWizardDirections, siteWizards, type DirectionPage } from "../db/schema";
import { mediaStorage, type MediaStorage } from "../media/storage";
import { log } from "../observability/log";
import { checkCustomCss } from "../themes/custom-css";
import { FONT_LIBRARY } from "../themes/fonts";
import { findPageWireframe, findSiteWireframe, PAGE_KINDS, pageWireframesFor, SITE_WIREFRAMES, type PageKind } from "../wireframes/wireframes";
import { designAnswersInWords } from "./design-questions";
import { hasOwnSite, wizardInspirationForModel } from "./inspiration";
import { SITE_FEATURES, SITE_PURPOSES, type SiteFeature } from "./site-features";
import { lockWizard, requireWizard } from "./site-wizards";

/**
 * Design directions in the New Site wizard (#295, grill Q4, Q17, Q18; ADR
 * 0014). Once the answers are checked, the AI site creator offers three
 * directions, each a Site wireframe, a Page wireframe for every Page the
 * features need, and the whole look as CSS (ADR 0011), with a why line. When
 * one of the sites is the Artist's own, to match, it offers one faithful
 * direction instead. The Designer may ask for a second set, mix directions,
 * or swap a direction's Site wireframe (a swap counts as a mix). Nothing is
 * saved to a Site: building one is #296.
 */

export const WIZARD_DIRECTIONS_OFFERED = 3;
/** Sets of directions per wizard (grill Q17). */
export const DIRECTION_ROUNDS_MAX = 2;
/** Mixes and Site wireframe swaps per wizard (grill Q17, Q18). */
export const DIRECTION_MIXES_MAX = 3;
/** Draft wizards with directions open at once in a Workspace (grill Q17). */
export const OPEN_DRAFTS_MAX = 3;
export const WIZARD_MIX_MAX_LENGTH = 1000;
const NAME_MAX_LENGTH = 60;
const WHY_MAX_LENGTH = 600;

/** The kinds of Page each feature adds. A contact form is a booking page for a Site that is for getting booked. */
export const FEATURE_PAGES: Record<SiteFeature, (purpose: string | null) => PageKind[]> = {
  news: () => ["news"],
  gigs: () => ["gigs"],
  releases: () => ["releases"],
  songs: () => ["songs"],
  photos: () => ["photos"],
  videos: () => ["videos"],
  about: () => ["about", "lineup"],
  "press-kit": () => ["epk"],
  "fan-club": () => ["fan-club"],
  "mailing-list": () => ["mailing-list"],
  contact: (purpose) => [purpose === "get-booked" ? "book-us" : "enquiry"],
  search: () => ["search"],
  // A link in the menu, not a Page of its own (#296).
  shop: () => [],
  // Plus features: never ticked in a wizard (a new Site starts on Standard).
  "audio-player": () => [],
  "links-page": () => ["links"],
  countdown: () => ["countdown"],
  "social-feed": () => [],
};

/**
 * The kinds of Page a wizard's Site will have: Home, then each feature's,
 * in feature order. A kind with no Page wireframes yet is left out.
 */
export function pageKindsFor(features: readonly string[], purpose: string | null): PageKind[] {
  const kinds: PageKind[] = ["home", ...SITE_FEATURES.filter((f) => features.includes(f.id)).flatMap((f) => FEATURE_PAGES[f.id](purpose))];
  return [...new Set(kinds)].filter((kind) => pageWireframesFor(kind).length > 0);
}

type Checked = { ok: true; look: WireframeLook } | { ok: false; problem: string };

/** Check a direction the model gave: wireframes that exist, one Page wireframe for each kind asked for, and CSS the Site's checks accept. */
export function checkWireframeLook(answer: WireframeLook, kinds: readonly PageKind[]): Checked {
  if (!findSiteWireframe(answer.siteWireframe)) {
    return { ok: false, problem: `"${answer.siteWireframe}" is not a Site wireframe id. Use one of: ${SITE_WIREFRAMES.map((w) => w.id).join(", ")}.` };
  }
  const unasked = answer.pages.find((p) => !kinds.includes(p.kind as PageKind));
  if (unasked) return { ok: false, problem: `"${unasked.kind}" is not one of the kinds of Page asked for (${kinds.join(", ")}).` };
  const pages: DirectionPage[] = [];
  for (const kind of kinds) {
    const given = answer.pages.filter((p) => p.kind === kind);
    const options = pageWireframesFor(kind).map((w) => w.id);
    if (given.length !== 1) return { ok: false, problem: `Give exactly one Page wireframe for ${kind} (one of: ${options.join(", ")}).` };
    const wireframe = findPageWireframe(given[0].wireframe);
    if (wireframe?.kind !== kind) return { ok: false, problem: `"${given[0].wireframe}" is not a ${kind} Page wireframe. Use one of: ${options.join(", ")}.` };
    pages.push({ kind, wireframe: wireframe.id });
  }
  const css = checkCustomCss(answer.css);
  if (!css.ok) return { ok: false, problem: cssProblem(css) };
  return {
    ok: true,
    look: {
      name: answer.name.trim().slice(0, NAME_MAX_LENGTH) || "A direction",
      why: answer.why.trim().slice(0, WHY_MAX_LENGTH),
      siteWireframe: answer.siteWireframe,
      pages,
      css: css.css,
    },
  };
}

/** Check a set of directions: the usable ones, and what was wrong with the rest (or with how many there were). */
function checkLooks(answer: WireframeLook[], kinds: readonly PageKind[], wanted: number) {
  const checked = answer.slice(0, wanted).map((look) => checkWireframeLook(look, kinds));
  const looks = checked.flatMap((c) => (c.ok ? [c.look] : []));
  const problems = checked.flatMap((c, i) => (c.ok ? [] : [`Direction ${i + 1}: ${c.problem}`]));
  if (answer.length !== wanted) problems.unshift(`Give exactly ${wanted} ${wanted === 1 ? "direction" : "directions"}, not ${answer.length}.`);
  return { looks, problem: problems.join(" ") || null };
}

/** Fonts Band CMS downloads for a Site when its CSS names them. */
const DOWNLOADED_FONTS = FONT_LIBRARY.filter((font) => !font.installed).map((font) => font.family);

type WizardRow = typeof siteWizards.$inferSelect;

/** What every design request for this wizard tells the model. */
async function wizardContext(db: Db, row: WizardRow, storage: MediaStorage): Promise<WizardDesignContext & { kinds: PageKind[] }> {
  const [artist] = row.artistId
    ? await db.select({ name: artists.name, genre: artistProfiles.genre }).from(artists).leftJoin(artistProfiles, eq(artistProfiles.artistId, artists.id)).where(eq(artists.id, row.artistId))
    : [];
  const matchOwnSite = await hasOwnSite(db, row.id);
  const { images, references } = await wizardInspirationForModel(db, row.id, storage);
  const features = row.features ?? [];
  const kinds = pageKindsFor(features, row.purpose);
  return {
    kinds,
    artistName: artist?.name ?? row.newArtistName ?? "",
    genre: row.genre || artist?.genre || "",
    purpose: SITE_PURPOSES.find((p) => p.id === row.purpose)?.label ?? row.purpose ?? "",
    features: SITE_FEATURES.filter((f) => features.includes(f.id)).map((f) => f.label),
    brief: row.brief,
    answers: designAnswersInWords(row, matchOwnSite),
    asked: asksInWords(await asksOfWizard(db, row.id)),
    images,
    references,
    classNames: classNameReference(),
    fonts: DOWNLOADED_FONTS,
    siteWireframes: SITE_WIREFRAMES.map(({ id, name, description, suits }) => ({ id, name, description, suits })),
    pageKinds: kinds.map((kind) => ({ kind, title: PAGE_KINDS[kind].title, wireframes: pageWireframesFor(kind).map(({ id, name, description }) => ({ id, name, description })) })),
    matchOwnSite,
  };
}

/** Log a model call under the wizard, with what it cost. */
function logCall<T>(event: string, wizardId: string, model: DesignModel, answer: DesignModelAnswer<T>) {
  const { usage } = answer;
  log.info(event, {
    wizardId,
    model: usage?.model ?? model.name,
    outcome: answer.ok ? "answered" : answer.reason,
    // Named so the log's secret filter (which hides fields named like "token") lets them through.
    usedInput: usage?.inputTokens ?? 0,
    usedOutput: usage?.outputTokens ?? 0,
    costEstimateUsd: usage ? costEstimateUsd(usage) : null,
  });
}

/** Ask, and once more with what was wrong if the answer can't all be used; the usable directions either way. */
async function askChecked(
  wizardId: string,
  model: DesignModel,
  kinds: readonly PageKind[],
  wanted: number,
  call: (retry?: { answer: WireframeLook[]; problem: string }) => Promise<DesignModelAnswer<WireframeLook[]>>,
  /** True when the first answer asked the Designer instead (#300): nothing to check or send back. */
  asked: () => boolean = () => false,
) {
  const first = await call();
  logCall("wizard.directions_model_called", wizardId, model, first);
  if (!first.ok) return first;
  if (asked()) return { ok: true as const, looks: [] };
  const checked = checkLooks(first.answer, kinds, wanted);
  if (!checked.problem) return { ok: true as const, looks: checked.looks };
  log.info("wizard.directions_retried", { wizardId, problem: checked.problem.slice(0, 500) });
  const second = await call({ answer: first.answer, problem: checked.problem });
  logCall("wizard.directions_model_called", wizardId, model, second);
  const again = second.ok ? checkLooks(second.answer, kinds, wanted) : null;
  // The better of the two: the second answer's usable directions, else the first's.
  const looks = again && again.looks.length >= checked.looks.length ? again.looks : checked.looks;
  return { ok: true as const, looks };
}


/** Store directions under the next numbers. */
async function storeDirections(db: Db, wizardId: string, looks: (WireframeLook & { origin: "offered" | "match" | "mix" | "swap"; round?: number | null; asked?: string | null })[]) {
  return db.transaction(async (tx) => {
    await lockWizard(tx, wizardId);
    const [{ last }] = await tx.select({ last: max(siteWizardDirections.number) }).from(siteWizardDirections).where(eq(siteWizardDirections.wizardId, wizardId));
    const rows = looks.map((look, i) => ({
      wizardId,
      number: (last ?? 0) + i + 1,
      origin: look.origin,
      round: look.round ?? null,
      name: look.name,
      why: look.why,
      siteWireframe: look.siteWireframe,
      pages: look.pages,
      css: look.css,
      asked: look.asked ?? null,
    }));
    return tx.insert(siteWizardDirections).values(rows).returning({ id: siteWizardDirections.id, number: siteWizardDirections.number });
  });
}

/** Take back a counted set or mix the model didn't give. */
async function refund(db: Db, wizardId: string, counter: "directionRounds" | "directionMixes") {
  const column = siteWizards[counter];
  await db.update(siteWizards).set({ [counter]: sql`${column} - 1` }).where(and(eq(siteWizards.id, wizardId), gt(column, 0)));
}

/**
 * Ask the AI site creator for a set of directions: three (different from any
 * set before), or one matching the Artist's own site. Refused until the
 * answers are checked, past DIRECTION_ROUNDS_MAX sets, and for a wizard's
 * first set while OPEN_DRAFTS_MAX others in the Workspace have directions.
 * A set the model fails to give is not counted.
 */
export async function askWizardDirections(db: Db, actor: Actor, wizardId: string, model: DesignModel | null, storage: MediaStorage = mediaStorage()) {
  const row = await requireWizard(db, actor, wizardId);
  if (!model) throw new WorkspaceError("ai-not-set-up");
  if (!row.checkedAt) throw new WorkspaceError("wizard-not-checked");
  // The creator's asks (#300) are answered or skipped first; once it has asked, it may not ask again.
  const earlierAsks = await asksOfWizard(db, wizardId);
  if (earlierAsks.some(isOpen)) throw new WorkspaceError("wizard-asks-open");
  const mayAsk = earlierAsks.length === 0;

  // Counted before the call, under a Workspace-wide lock so two first sets can't both pass the draft limit.
  const round = await db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(hashtext(${`wizard-directions:${row.workspaceId}`}))`);
    const [counted] = await tx
      .update(siteWizards)
      .set({ directionRounds: sql`${siteWizards.directionRounds} + 1` })
      .where(and(eq(siteWizards.id, wizardId), sql`${siteWizards.directionRounds} < ${DIRECTION_ROUNDS_MAX}`))
      .returning({ rounds: siteWizards.directionRounds });
    if (!counted) throw new WorkspaceError("wizard-directions-limit");
    if (counted.rounds === 1) {
      const [{ open }] = await tx
        .select({ open: count() })
        .from(siteWizards)
        .where(and(eq(siteWizards.workspaceId, row.workspaceId), ne(siteWizards.id, wizardId), gt(siteWizards.directionRounds, 0)));
      if (open >= OPEN_DRAFTS_MAX) throw new WorkspaceError("wizard-drafts-limit");
    }
    return counted.rounds;
  });

  // From here on a set the model doesn't give, for whatever reason, is given back.
  try {
    const { kinds, ...context } = await wizardContext(db, row, storage);
    // Matching the Artist's own site gives one faithful version: there is no second set to ask for.
    if (context.matchOwnSite && round > 1) throw new WorkspaceError("wizard-directions-limit");
    const wanted = context.matchOwnSite ? 1 : WIZARD_DIRECTIONS_OFFERED;
    const earlier = (await directionsOf(db, wizardId)).filter((d) => d.origin === "offered" || d.origin === "match").map(lookOf);
    let asks: ReturnType<typeof asksFrom> = [];
    const answer = await askChecked(
      wizardId,
      model,
      kinds,
      wanted,
      async (retry) => {
        const given = await askForWizard(db, row.workspaceId, () => model.wizardDirections({ ...context, count: wanted, earlier, mayAsk: mayAsk && !retry, retry }));
        if (!given.ok) return given;
        if (mayAsk && !retry) asks = asksFrom(given.answer.asks);
        return { ...given, answer: given.answer.directions };
      },
      () => asks.length > 0,
    );
    if (answer.ok && asks.length > 0) {
      // Asking gives no directions, so the set isn't counted (the refund below).
      await storeAsks(db, { wizardId }, asks);
      log.info("wizard.creator_asked", { wizardId, asks: asks.length, files: asks.filter((a) => a.kind === "file").length });
      await refund(db, wizardId, "directionRounds");
      return "asking" as const;
    }
    if (!answer.ok || answer.looks.length === 0) throw new WorkspaceError(!answer.ok && answer.reason === "refused" ? "wizard-directions-refused" : "wizard-directions-failed");
    await storeDirections(db, wizardId, answer.looks.map((look) => ({ ...look, origin: context.matchOwnSite ? "match" : "offered", round })));
    log.info("wizard.directions_offered", { wizardId, round, count: answer.looks.length, matchOwnSite: context.matchOwnSite });
    return "offered" as const;
  } catch (error) {
    await refund(db, wizardId, "directionRounds");
    throw error;
  }
}

/** A stored direction as the model sees it. */
function lookOf(d: typeof siteWizardDirections.$inferSelect): WireframeLook {
  return { name: d.name, why: d.why, siteWireframe: d.siteWireframe, pages: d.pages, css: d.css };
}

/** Count a mix or swap before making it; refused past DIRECTION_MIXES_MAX. */
async function countMix(db: Db, wizardId: string) {
  const [counted] = await db
    .update(siteWizards)
    .set({ directionMixes: sql`${siteWizards.directionMixes} + 1` })
    .where(and(eq(siteWizards.id, wizardId), sql`${siteWizards.directionMixes} < ${DIRECTION_MIXES_MAX}`))
    .returning({ mixes: siteWizards.directionMixes });
  if (!counted) throw new WorkspaceError("wizard-mixes-limit", "instruction");
}

async function directionsOf(db: Db, wizardId: string) {
  return db.select().from(siteWizardDirections).where(eq(siteWizardDirections.wizardId, wizardId)).orderBy(asc(siteWizardDirections.number));
}

/** Ask for a new direction mixing those offered, as the Designer asked ("the fonts of 2 with the colours of 1"). */
export async function mixWizardDirections(db: Db, actor: Actor, wizardId: string, input: { instruction: string }, model: DesignModel | null, storage: MediaStorage = mediaStorage()) {
  const row = await requireWizard(db, actor, wizardId);
  if (!model) throw new WorkspaceError("ai-not-set-up");
  const instruction = input.instruction.trim();
  if (!instruction) throw new WorkspaceError("wizard-mix-missing", "instruction");
  if (instruction.length > WIZARD_MIX_MAX_LENGTH) throw new WorkspaceError("wizard-mix-too-long", "instruction");
  const offered = await directionsOf(db, wizardId);
  if (offered.length === 0) throw new WorkspaceError("wizard-directions-none");
  await countMix(db, wizardId);

  // From here on a mix the model doesn't give, for whatever reason, is given back.
  try {
    const { kinds, ...context } = await wizardContext(db, row, storage);
    const looks = offered.map((d) => ({ ...lookOf(d), number: d.number }));
    const answer = await askChecked(wizardId, model, kinds, 1, async (retry) => {
      const one = await askForWizard(db, row.workspaceId, () => model.wizardMix({ ...context, offered: looks, instruction, retry: retry && { answer: retry.answer[0], problem: retry.problem } }));
      return one.ok ? { ...one, answer: [one.answer] } : one;
    });
    if (!answer.ok || answer.looks.length === 0) throw new WorkspaceError(!answer.ok && answer.reason === "refused" ? "wizard-mix-refused" : "wizard-mix-failed", "instruction");
    await storeDirections(db, wizardId, [{ ...answer.looks[0], origin: "mix", asked: instruction }]);
    log.info("wizard.directions_mixed", { wizardId });
  } catch (error) {
    await refund(db, wizardId, "directionMixes");
    throw error;
  }
}

/**
 * A copy of a direction on another Site wireframe, keeping its Page
 * wireframes and CSS: no model call, but it counts as a mix (grill Q18).
 */
export async function swapSiteWireframe(db: Db, actor: Actor, wizardId: string, directionId: string, siteWireframe: string) {
  await requireWizard(db, actor, wizardId);
  const [direction] = isUuid(directionId)
    ? await db.select().from(siteWizardDirections).where(and(eq(siteWizardDirections.id, directionId), eq(siteWizardDirections.wizardId, wizardId)))
    : [];
  if (!direction) throw new WorkspaceError("wizard-direction-not-found");
  const wireframe = findSiteWireframe(siteWireframe);
  if (!wireframe) throw new WorkspaceError("wizard-wireframe-unknown", `swap-${direction.id}`);
  if (wireframe.id === direction.siteWireframe) throw new WorkspaceError("wizard-wireframe-same", `swap-${direction.id}`);
  await countMix(db, wizardId).catch((error: unknown) => {
    throw error instanceof WorkspaceError ? new WorkspaceError(error.code, `swap-${direction.id}`) : error;
  });
  await storeDirections(db, wizardId, [
    { ...lookOf(direction), siteWireframe: wireframe.id, origin: "swap", asked: `Direction ${direction.number} with the ${wireframe.name} Site wireframe` },
  ]);
  log.info("wizard.direction_swapped", { wizardId, from: direction.id, siteWireframe: wireframe.id });
}

export type WizardDirectionView = Awaited<ReturnType<typeof wizardDirectionsFor>>["directions"][number];

/** What the directions step shows: every direction offered, newest set last, and what may still be asked for. */
export async function wizardDirectionsFor(db: Db, actor: Actor, wizardId: string) {
  const row = await requireWizard(db, actor, wizardId);
  const directions = (await directionsOf(db, wizardId)).map((d) => ({
    id: d.id,
    number: d.number,
    origin: d.origin,
    round: d.round,
    name: d.name,
    why: d.why,
    siteWireframe: d.siteWireframe,
    siteWireframeName: findSiteWireframe(d.siteWireframe)?.name ?? d.siteWireframe,
    pages: d.pages.map((p) => {
      const kind = p.kind as PageKind;
      return { kind, title: PAGE_KINDS[kind]?.title ?? p.kind, path: PAGE_KINDS[kind]?.path ?? "/", wireframe: p.wireframe, wireframeName: findPageWireframe(p.wireframe)?.name ?? p.wireframe };
    }),
    css: d.css,
    asked: d.asked,
  }));
  return {
    checked: row.checkedAt !== null,
    matchOwnSite: await hasOwnSite(db, wizardId),
    directions,
    roundsLeft: DIRECTION_ROUNDS_MAX - row.directionRounds,
    mixesLeft: DIRECTION_MIXES_MAX - row.directionMixes,
    /** What the creator asked before designing (#300), and how each was answered. */
    asks: (await asksOfWizard(db, wizardId)).map((a) => ({ id: a.id, number: a.number, kind: a.kind, text: a.text, choices: a.choices, open: isOpen(a), answer: a.answer, skipped: a.skipped })),
  };
}
