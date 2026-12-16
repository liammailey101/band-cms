import { and, asc, count, eq, gte, inArray, isNull, lt, sql } from "drizzle-orm";
import { mayOnArtist, type Actor } from "../admin/permissions";
import { WorkspaceError } from "../admin/workspace-error";
import { componentRegistry, type ComponentRegistry } from "../components/registry";
import type { Db } from "../db/client";
import { isUniqueViolation } from "../db/errors";
import { creatorAsks, designSteps, newsPosts, staff, type DesignStepBefore, type PageDraft, type ProfileProposal, type StoredAim } from "../db/schema";
import { saveArtistProfileText } from "../content/artist-profile";
import { startAiNewsDrafts } from "../content/news";
import { log } from "../observability/log";
import { setSiteDrafts, siteDrafts, type SiteDraft } from "../page-builder/page-builder";
import { checkCustomCss } from "../themes/custom-css";
import { addThemeVersion, loadSiteTheme } from "../themes/themes";
import type { AskAnswered, DesignModel, RefineRequest, SiteState, StepAnswer, StepPicture } from "./design-model";
import { aimAt, storedAim, type Aim, type SentAim } from "./design-aim";
import { asksFrom, asksInWords, asksOfSteps, checkedAnswer, isOpen, recordAnswer, storeAsks, ASK_FILE_MAX_BYTES, ASK_PHOTO_TAG, type AskReply } from "./creator-asks";
import { checkDesign, type DesignCheckRun } from "./design-checks";
import { failuresProblem } from "./page-checks";
import { artistWordsOf, checkWords } from "./design-words";
import { askLogged, briefMaterialOf, contextFor, cssProblem, sessionForDesign, usableImages } from "./design-sessions";
import { requireStepAllowed, stepAllowance } from "./creator-purchase";
import { isUuid } from "../admin/uuid";
import { inspectUpload } from "../media/inspect";
import { deleteMedia, uploadMedia } from "../media/media";
import type { MediaStorage } from "../media/storage";

/**
 * Refining a built Site in steps (CONTEXT.md: Design session; #211). Each
 * suggestion the Designer types (with pictures if they like) is one step:
 * the creator reads the Site as its Drafts hold it now, hand edits included,
 * and its answer goes straight into the Drafts and a new unpublished Theme
 * version. Each step keeps what it replaced, so steps can be undone back to
 * any earlier point. Nothing goes live until the Designer publishes.
 */

export const STEP_SUGGESTION_MAX_LENGTH = 2000;
export const STEP_PICTURES_MAX = 3;
export const STEP_PICTURE_MAX_BYTES = 5 * 1024 * 1024;
/** Pictures the model can look at. */
const PICTURE_TYPES: readonly StepPicture["mediaType"][] = ["image/png", "image/jpeg", "image/webp", "image/gif"];
/** Earlier steps sent with each one, newest last, so the model knows what it already did. */
const EARLIER_STEPS_SENT = 10;
/** A step still "working" after this was cut off (the server stopped mid-step); it no longer blocks the next. Over the step route's 800s. */
const STEP_CUT_OFF_MS = 15 * 60_000;
/** No fix round starts after this long into a step, so the step ends well inside the route's time. */
const FIX_BUDGET_MS = 6 * 60_000;

/** Settings kinds the creator may change; pictures, Content picks and rich text stay the Designer's. */
const CHANGEABLE_KINDS = new Set(["text", "textarea", "url", "number", "checkbox", "select", "date", "time"]);

/** A picture as it came from the form; its bytes are read only once its count and size pass. */
export type SentPicture = { name: string; type: string; size: number; bytes: () => Promise<Uint8Array> };

/** What a checked step changes: the CSS, and for each Page the settings to change on each Component it named. */
type Planned = { css: string; settings: Map<string, Map<string, Record<string, unknown>>> };

/** Check a step's answer against the Site as it is; what was wrong is said in words the model can act on. */
export function checkStep(answer: StepAnswer, pages: SiteDraft[], usable: ReadonlySet<string> = new Set(), registry: ComponentRegistry = componentRegistry): { ok: true; planned: Planned } | { ok: false; problem: string } {
  const css = checkCustomCss(answer.css);
  if (!css.ok) return { ok: false, problem: cssProblem(css) };
  const problems: string[] = [];
  const settings = new Map<string, Map<string, Record<string, unknown>>>();
  for (const change of answer.componentChanges) {
    const page = pages.find((p) => p.path === change.path);
    const placed = page?.draft.components.find((c) => c.id === change.componentId);
    const definition = placed ? registry.get(placed.type) : null;
    if (!page || !placed || !definition) {
      problems.push(`There is no Component ${change.componentId} on the Page ${change.path}.`);
      continue;
    }
    let props: unknown;
    try {
      props = JSON.parse(change.props);
    } catch {
      problems.push(`The settings for ${change.componentId} are not JSON.`);
      continue;
    }
    if (typeof props !== "object" || props === null || Array.isArray(props)) {
      problems.push(`The settings for ${change.componentId} must be a JSON object.`);
      continue;
    }
    const given = props as Record<string, unknown>;
    // A picture setting may take a brief image ticked "use on the Site", never anything else.
    const refused = Object.keys(given).filter(
      (name) =>
        !definition.fields.some(
          (field) => field.name === name && (CHANGEABLE_KINDS.has(field.kind) || (field.kind === "media" && field.accept === "image" && typeof given[name] === "string" && usable.has(given[name]))),
        ),
    );
    if (refused.length > 0) {
      problems.push(`${definition.name} (${change.componentId}) has no setting you may change called ${refused.join(", ")}.`);
      continue;
    }
    const earlier = settings.get(page.pageId)?.get(placed.id) ?? {};
    const parsed = definition.schema.safeParse({ ...placed.props, ...earlier, ...props });
    if (!parsed.success) {
      problems.push(`The settings for ${definition.name} (${change.componentId}) are not valid: ${parsed.error.issues.map((i) => `${i.path.join(".")} ${i.message}`).join("; ")}.`);
      continue;
    }
    const onPage = settings.get(page.pageId) ?? new Map<string, Record<string, unknown>>();
    onPage.set(placed.id, { ...earlier, ...(props as Record<string, unknown>) });
    settings.set(page.pageId, onPage);
  }
  if (problems.length > 0) return { ok: false, problem: problems.join(" ") };
  return { ok: true, planned: { css: css.css, settings } };
}

/**
 * A Page's Draft with a step's settings put onto its Components as they are
 * now, so a hand edit to any other setting or Component is kept. A Component
 * taken away since, or whose settings no longer pass with the change, is
 * left as it is.
 */
function withSettings(draft: PageDraft, settings: Map<string, Record<string, unknown>>, registry: ComponentRegistry = componentRegistry): PageDraft {
  return {
    ...draft,
    components: draft.components.map((component) => {
      const change = settings.get(component.id);
      const parsed = change ? registry.get(component.type)?.schema.safeParse({ ...component.props, ...change }) : undefined;
      return parsed?.success ? { ...component, props: parsed.data as Record<string, unknown> } : component;
    }),
  };
}

/** The pictures sent with a suggestion, refused if there are too many, too big, or not pictures the model reads. */
async function picturesFrom(sent: SentPicture[]): Promise<StepPicture[]> {
  const given = sent.filter((p) => p.size > 0);
  if (given.length > STEP_PICTURES_MAX) throw new WorkspaceError("step-pictures-too-many", "pictures");
  const checked = given.map((picture) => {
    const mediaType = PICTURE_TYPES.find((t) => t === picture.type);
    if (!mediaType) throw new WorkspaceError("step-picture-unsupported", "pictures");
    if (picture.size > STEP_PICTURE_MAX_BYTES) throw new WorkspaceError("step-picture-too-big", "pictures");
    return { picture, mediaType };
  });
  return Promise.all(
    checked.map(async ({ picture, mediaType }) => {
      const bytes = await picture.bytes();
      if (bytes.length > STEP_PICTURE_MAX_BYTES) throw new WorkspaceError("step-picture-too-big", "pictures");
      return { name: picture.name.slice(0, 200) || "picture", mediaType, base64: Buffer.from(bytes).toString("base64") };
    }),
  );
}

/** The session, for someone who may design the Site, once the Site has been built from one of its directions (or when it refines the Site as it is). */
async function builtSession(db: Db, actor: Actor, siteId: string, sessionId: string) {
  const found = await sessionForDesign(db, actor, siteId, sessionId);
  if (!found.session.builtDirectionId && !found.session.refinesSite) throw new WorkspaceError("design-not-built");
  return found;
}

/** Times the creator is sent back to fix what the accessibility check found, after its step is in the Drafts. */
export const FIX_ROUNDS = 2;

/**
 * A step stopped part way: done if its changes are already in the Drafts (it
 * can be undone like any other), failed if nothing was changed.
 */
const STOPPED = {
  status: sql<string>`case when ${designSteps.before} is null then 'failed' else 'done' end`,
  failure: sql<string | null>`case when ${designSteps.before} is null then 'failed' end`,
};

const replyOf = (answer: StepAnswer) => answer.reply.trim().slice(0, 2000) || "Done.";

/**
 * Put a checked answer into the Drafts and, if its CSS differs, a new Theme
 * version, keeping on the step what each Page and the CSS were before the
 * step's first answer went in. `cssNow` is the CSS the creator's answer
 * replaces: if it was changed by hand meanwhile, nothing changes.
 */
async function applyStep(db: Db, actor: Actor, siteId: string, stepId: string, planned: Planned, { reply, cssNow }: { reply: string; cssNow: string }) {
  return db.transaction(async (tx) => {
    const inTx = tx as unknown as Db;
    // A step cut off while the creator thought (and so marked failed or done) changes nothing more: another may be working now.
    const [still] = await tx.select({ status: designSteps.status, before: designSteps.before }).from(designSteps).where(eq(designSteps.id, stepId)).for("update");
    if (still?.status !== "working") return { ok: false as const, failure: "failed" as const };
    // Read again under lock: a hand edit made while the creator thought is kept, as only the settings it named change.
    const nowDrafts = await siteDrafts(tx, siteId, { lock: true });
    const theme = await loadSiteTheme(inTx, siteId, { preview: true });
    const cssChanged = planned.css !== cssNow;
    // CSS changed by hand while the creator thought would be lost under the step's CSS.
    if (cssChanged && theme.customCss !== cssNow) {
      if (!still.before) await tx.update(designSteps).set({ status: "failed", failure: "changed" }).where(eq(designSteps.id, stepId));
      return { ok: false as const, failure: "changed" as const };
    }
    const before: DesignStepBefore = still.before ?? { customCss: theme.customCss, pages: [] };
    const drafts: { pageId: string; draft: PageDraft }[] = [];
    const paths: string[] = [];
    for (const [pageId, settings] of planned.settings) {
      const page = nowDrafts.find((p) => p.pageId === pageId);
      if (!page) continue;
      // A Page an earlier answer of this step changed already has its before kept.
      if (!before.pages.some((p) => p.pageId === pageId)) before.pages.push({ pageId, draft: page.stored });
      drafts.push({ pageId, draft: withSettings(page.draft, settings) });
      paths.push(page.path);
    }
    await setSiteDrafts(tx, siteId, drafts);
    if (cssChanged) await addThemeVersion(inTx, actor, siteId, { customCss: planned.css });
    await tx.update(designSteps).set({ reply, before }).where(eq(designSteps.id, stepId));
    return { ok: true as const, paths, cssChanged, css: planned.css };
  });
}

/**
 * Take one refining step: the creator reads the Site as it is now and its
 * answer goes into the Drafts and a new unpublished Theme version. An
 * unusable answer is sent back once. With `check`, the changed Pages are
 * then checked for accessibility (#213) and the creator fixes what fails,
 * up to FIX_ROUNDS times, before the step shows as done; what's left is kept
 * on the Site. Only one step of a session works at a time. Returns the
 * step's number and whether it changed anything.
 */
export async function takeDesignStep(
  db: Db,
  actor: Actor,
  siteId: string,
  sessionId: string,
  input: { suggestion: string; pictures: SentPicture[]; aim?: SentAim | null },
  model: DesignModel | null,
  options: { now?: Date; check?: DesignCheckRun } = {},
) {
  const startedAt = Date.now();
  const { site, session } = await builtSession(db, actor, siteId, sessionId);
  if (!model) throw new WorkspaceError("ai-not-set-up");
  const suggestion = input.suggestion.trim();
  if (!suggestion) throw new WorkspaceError("step-missing", "suggestion");
  if (suggestion.length > STEP_SUGGESTION_MAX_LENGTH) throw new WorkspaceError("step-too-long", "suggestion");
  const pictures = await picturesFrom(input.pictures);
  // Checked before the step starts: a part removed by hand since the preview loaded is refused, not guessed at.
  const aim = input.aim ? aimAt(input.aim, await siteDrafts(db, siteId)) : null;
  const now = options.now ?? new Date();

  // A step working past the cut-off is stopped first, and stays stopped even if this one is refused below.
  const cutOff = await db
    .update(designSteps)
    .set(STOPPED)
    .where(and(eq(designSteps.sessionId, session.id), eq(designSteps.status, "working"), lt(designSteps.createdAt, new Date(now.getTime() - STEP_CUT_OFF_MS))))
    .returning({ number: designSteps.number });
  for (const { number } of cutOff) log.warn("design.step_failed", { designSessionId: session.id, number, failure: "failed", cutOff: true });
  const step = await db.transaction(async (tx) => {
    // A step waiting on its Creator asks (#300) is answered or skipped first.
    const [waiting] = await tx.select({ id: designSteps.id }).from(designSteps).where(and(eq(designSteps.sessionId, session.id), eq(designSteps.status, "asking"))).limit(1);
    if (waiting) throw new WorkspaceError("design-step-asking");
    // Within the creator's 30 days and fair-use caps (#215), the Pro Plan's steps this month (#216), or a step pack (#217).
    const taken = await requireStepAllowed(tx, siteId, now);
    const [{ last }] = await tx.select({ last: count() }).from(designSteps).where(eq(designSteps.sessionId, session.id));
    try {
      const [made] = await tx
        .insert(designSteps)
        .values({ sessionId: session.id, number: last + 1, createdBy: actor.id, suggestion, fileNames: pictures.map((p) => p.name), aim: aim && storedAim(aim), ...taken })
        .returning({ id: designSteps.id, number: designSteps.number });
      return made;
    } catch (error) {
      if (isUniqueViolation(error, "design_steps_one_working") || isUniqueViolation(error, "design_steps_session_number")) throw new WorkspaceError("design-step-working");
      throw error;
    }
  });
  log.info("design.step_started", { designSessionId: session.id, number: step.number, pictures: pictures.length, aimed: aim !== null });
  return runStep(db, actor, { site, session, step, startedAt }, { suggestion, pictures, aim, answers: [], mayAsk: true, alsoUsable: [] }, model, options.check);
}

/** What one run of a step works from: the suggestion, and once its Creator asks are answered (#300), the answers and any photos sent. */
type StepInput = { suggestion: string; pictures: StepPicture[]; aim: Aim | null; answers: AskAnswered[]; mayAsk: boolean; alsoUsable: readonly string[] };

/**
 * Run a step that is "working": ask the model, then either keep its Creator
 * asks and wait ("asking"), or put its answer into the Drafts, check it and
 * let the creator fix what fails. Returns the step's number, whether it
 * changed anything, and whether it waits on the Designer.
 */
async function runStep(
  db: Db,
  actor: Actor,
  { site, session, step, startedAt }: Pick<Awaited<ReturnType<typeof builtSession>>, "site" | "session"> & { step: { id: string; number: number }; startedAt: number },
  { suggestion, pictures, aim, answers, mayAsk, alsoUsable }: StepInput,
  model: DesignModel,
  check: DesignCheckRun | undefined,
): Promise<{ number: number; ok: boolean; asking?: true }> {
  const siteId = site.id;
  try {
    const earlier = await db
      .select({ suggestion: designSteps.suggestion, reply: designSteps.reply })
      .from(designSteps)
      .where(and(eq(designSteps.sessionId, session.id), eq(designSteps.status, "done"), isNull(designSteps.undoneAt)))
      .orderBy(asc(designSteps.number));
    const pages = await siteDrafts(db, siteId);
    const material = await briefMaterialOf(db, session.id);
    const usable = new Set([...usableImages(material), ...alsoUsable]);
    const { customCss } = await loadSiteTheme(db, siteId, { preview: true });
    const state: SiteState = { customCss, pages: pages.map(({ path, title, draft }) => ({ path, title, components: draft.components })), artist: await artistWordsOf(db, site.artistId) };
    // Only those who may add Content get News posts started as Drafts; for a Designer, the preview's sample content stands in (LL, Dec 14).
    const mayWriteNews = await mayOnArtist(db, actor, site.artistId, "edit-content");
    /** The answer checked as a whole: its changes to the Site, then its words (#214). */
    const verify = async (given: StepAnswer) => {
      const changes = checkStep(given, pages, usable);
      if (!changes.ok) return changes;
      const words = await checkWords(db, site.artistId, mayWriteNews ? given : { ...given, newsDrafts: [] });
      return words.ok ? { ok: true as const, planned: changes.planned, words: words.words } : words;
    };
    const request: RefineRequest = {
      ...contextFor(site, session.brief, material),
      site: state,
      earlier: earlier.slice(-EARLIER_STEPS_SENT).map((s) => ({ suggestion: s.suggestion, reply: s.reply ?? "" })),
      suggestion,
      mayWriteNews,
      pictures,
      aim,
      mayAsk,
      answers,
    };
    let answer = await askLogged(db, session.id, model, () => model.refine(request));
    // Creator asks (#300): the step waits on the Designer, changing nothing yet; answering them carries it on, as the same step.
    const asks = mayAsk && answer.ok ? asksFrom(answer.answer.asks) : [];
    if (answer.ok && asks.length > 0) {
      const reply = replyOf(answer.answer);
      const asked = await db.transaction(async (tx) => {
        const [still] = await tx.select({ status: designSteps.status }).from(designSteps).where(eq(designSteps.id, step.id)).for("update");
        if (still?.status !== "working") return false;
        await storeAsks(tx, { stepId: step.id }, asks);
        await tx.update(designSteps).set({ status: "asking", reply }).where(eq(designSteps.id, step.id));
        return true;
      });
      if (!asked) return { number: step.number, ok: false };
      log.info("design.step_asking", { designSessionId: session.id, number: step.number, asks: asks.length, files: asks.filter((a) => a.kind === "file").length });
      return { number: step.number, ok: true, asking: true };
    }
    let checked = answer.ok ? await verify(answer.answer) : null;
    if (answer.ok && checked && !checked.ok) {
      log.info("design.answer_refused", { designSessionId: session.id, problem: checked.problem });
      const retry = { answer: answer.answer, problem: checked.problem };
      answer = await askLogged(db, session.id, model, () => model.refine({ ...request, retry }));
      checked = answer.ok ? await verify(answer.answer) : null;
    }
    if (!answer.ok || !checked?.ok) {
      const failure = !answer.ok && answer.reason === "refused" ? "refused" : "failed";
      await db.update(designSteps).set({ status: "failed", failure }).where(and(eq(designSteps.id, step.id), eq(designSteps.status, "working")));
      log.warn("design.step_failed", { designSessionId: session.id, number: step.number, failure });
      return { number: step.number, ok: false as const };
    }
    const first = await applyStep(db, actor, siteId, step.id, checked.planned, { reply: replyOf(answer.answer), cssNow: customCss });
    if (!first.ok) {
      log.warn("design.step_failed", { designSessionId: session.id, number: step.number, failure: first.failure });
      return { number: step.number, ok: false as const };
    }
    let applied = first;
    let lastAnswer = answer.answer;
    let words = checked.words;
    let changedPaths = first.paths;
    // The step stays "working" (unseen) while the creator fixes what the accessibility check finds, a few times at most.
    let report = check ? await checkDesign(db, siteId, session.id, check, first.cssChanged ? "all" : changedPaths) : null;
    for (let round = 1; report?.state === "failed" && round <= FIX_ROUNDS && Date.now() - startedAt < FIX_BUDGET_MS; round++) {
      log.info("design.step_fixing", { designSessionId: session.id, number: step.number, round, failures: report.failures.length });
      const retry = { answer: lastAnswer, problem: failuresProblem(report.failures) };
      const again = await askLogged(db, session.id, model, () => model.refine({ ...request, retry }));
      const fixed = again.ok ? await verify(again.answer) : null;
      if (!again.ok || !fixed?.ok) break;
      lastAnswer = again.answer;
      const next = await applyStep(db, actor, siteId, step.id, fixed.planned, { reply: replyOf(again.answer), cssNow: applied.css });
      // CSS edited by hand meanwhile: the step stays as it was, rather than lose that edit.
      if (!next.ok) break;
      applied = next;
      words = fixed.words;
      changedPaths = [...new Set([...changedPaths, ...next.paths])];
      report = await checkDesign(db, siteId, session.id, check!, next.cssChanged ? "all" : changedPaths);
    }
    // The words of the answer that stands go in last, once: News posts as Drafts, profile text as a proposal.
    const wrote = await db.transaction(async (tx) => {
      const [still] = await tx.select({ status: designSteps.status }).from(designSteps).where(eq(designSteps.id, step.id)).for("update");
      if (still?.status !== "working") return null;
      const newsPostIds = await startAiNewsDrafts(tx, site.artistId, actor.id, words.news);
      const profileProposal: ProfileProposal | null = words.profile && { ...words.profile, answer: null, answeredBy: null };
      await tx.update(designSteps).set({ status: "done", newsPostIds, profileProposal }).where(eq(designSteps.id, step.id));
      return { newsPostIds, profile: profileProposal !== null };
    });
    for (const newsPostId of wrote?.newsPostIds ?? []) log.info("news.created", { artistId: site.artistId, newsPostId, madeByAi: true });
    log.info("design.step_taken", {
      designSessionId: session.id,
      number: step.number,
      pages: changedPaths.length,
      cssChanged: applied.css !== customCss,
      check: report?.state ?? "not-run",
      newsDrafts: wrote?.newsPostIds.length ?? 0,
      profileProposed: wrote?.profile ?? false,
    });
    return { number: step.number, ok: true as const };
  } catch (error) {
    await db.update(designSteps).set(STOPPED).where(and(eq(designSteps.id, step.id), eq(designSteps.status, "working")));
    log.warn("design.step_failed", { designSessionId: session.id, number: step.number, failure: "failed", errorName: error instanceof Error ? error.name : "unknown" });
    return { number: step.number, ok: false as const };
  }
}

/**
 * Answer one of a waiting step's Creator asks (#300): with a typed or picked
 * answer, a photo (which goes into the Artist's media library, its alt text
 * written before it can be published), or "Skip, you choose". Once every ask
 * of the step is answered the step carries on, as the same step and at no
 * extra cost: the creator gets the answers, may place the photos, and may
 * not ask again. Returns the step's number and, if it carried on, whether
 * it changed anything.
 */
export async function answerStepAsk(
  db: Db,
  actor: Actor,
  siteId: string,
  sessionId: string,
  askId: string,
  reply: AskReply,
  model: DesignModel | null,
  options: { check?: DesignCheckRun; storage?: MediaStorage; now?: Date } = {},
): Promise<{ number: number; carriedOn: boolean; ok: boolean; asking?: true }> {
  const startedAt = Date.now();
  const { site, session } = await builtSession(db, actor, siteId, sessionId);
  if (!model) throw new WorkspaceError("ai-not-set-up");
  if (!isUuid(askId)) throw new WorkspaceError("ask-not-found");
  const [found] = await db
    .select({ ask: creatorAsks, step: designSteps })
    .from(creatorAsks)
    .innerJoin(designSteps, eq(creatorAsks.stepId, designSteps.id))
    .where(and(eq(creatorAsks.id, askId), eq(designSteps.sessionId, session.id)));
  if (!found || found.step.status !== "asking") throw new WorkspaceError("ask-not-found");
  const { ask, step } = found;
  if (!isOpen(ask)) throw new WorkspaceError("ask-answered");

  if (reply.kind === "skip") await recordAnswer(db, ask.id, { answer: null, skipped: true }, actor.id, options.now);
  else if (reply.kind === "answer") await recordAnswer(db, ask.id, { answer: checkedAnswer(reply.answer) }, actor.id, options.now);
  else {
    const file = reply.file;
    if (file.size === 0) throw new WorkspaceError("ask-file-missing", "file");
    if (file.size > ASK_FILE_MAX_BYTES) throw new WorkspaceError("ask-file-too-big", "file");
    const inspected = await inspectUpload(new Uint8Array(await file.arrayBuffer()));
    if (!inspected.ok || inspected.kind !== "image") throw new WorkspaceError("ask-file-unsupported", "file");
    // Tagged like brief images, so the library's compulsory photo tag is met; alt text is written before it can be published.
    const item = await uploadMedia(db, actor, site.artistId, file, { storage: options.storage, tags: { names: [ASK_PHOTO_TAG], createSimilar: true } });
    const size = item.width && item.height ? `, ${item.width} by ${item.height} pixels` : "";
    try {
      await recordAnswer(db, ask.id, { answer: `Sent a photo, "${item.filename}"${size}, media id ${item.id}. Place it with a picture setting where you asked for it.`, mediaId: item.id }, actor.id, options.now);
    } catch (error) {
      // Answered meanwhile (another tab): the photo isn't kept.
      await deleteMedia(db, actor, site.artistId, item.id, { storage: options.storage });
      throw error;
    }
    log.info("design.ask_file_sent", { designSessionId: session.id, number: step.number, mediaId: item.id });
  }
  log.info("design.ask_answered", { designSessionId: session.id, number: step.number, ask: ask.number, how: reply.kind });

  const asks = await asksOfSteps(db, [step.id]);
  if (asks.some(isOpen)) return { number: step.number, carriedOn: false, ok: true, asking: true };
  // The last answer carries the step on: only one request gets to. It starts its time again, so the cut-off for a stuck step counts from now.
  const [resumed] = await db
    .update(designSteps)
    .set({ status: "working", createdAt: new Date() })
    .where(and(eq(designSteps.id, step.id), eq(designSteps.status, "asking")))
    .returning({ id: designSteps.id });
  if (!resumed) return { number: step.number, carriedOn: false, ok: true };
  log.info("design.step_resumed", { designSessionId: session.id, number: step.number });
  // The part it was aimed at, if it is still there; the pictures sent with the suggestion are not kept.
  let aim: Aim | null = null;
  if (step.aim) {
    try {
      aim = aimAt({ componentId: step.aim.componentId, part: step.aim.part ?? undefined }, await siteDrafts(db, siteId));
    } catch {
      aim = null;
    }
  }
  const alsoUsable = asks.flatMap((a) => (a.mediaId ? [a.mediaId] : []));
  const run = await runStep(db, actor, { site, session, step, startedAt }, { suggestion: step.suggestion, pictures: [], aim, answers: asksInWords(asks), mayAsk: false, alsoUsable }, model, options.check);
  return { number: step.number, carriedOn: true, ok: run.ok };
}

/**
 * Go back to just after step `to` (0: before the first step): every later
 * step still in place is undone, newest first, putting back the Drafts and
 * CSS it replaced. That includes hand edits made to those Pages since, as
 * the screen says. The CSS goes into a new unpublished Theme version, so
 * nothing is lost from the Theme's history. With `check`, the Site is then
 * checked for accessibility. Returns how many were undone.
 */
export async function undoDesignSteps(db: Db, actor: Actor, siteId: string, sessionId: string, to: number, options: { now?: Date; check?: DesignCheckRun } = {}) {
  const now = options.now ?? new Date();
  const { session } = await builtSession(db, actor, siteId, sessionId);
  if (!Number.isInteger(to) || to < 0) throw new WorkspaceError("design-not-found");
  const undone = await db.transaction(async (tx) => {
    const steps = await tx.select().from(designSteps).where(eq(designSteps.sessionId, session.id)).orderBy(asc(designSteps.number)).for("update");
    if (steps.some((s) => s.status === "working" && s.createdAt.getTime() > now.getTime() - STEP_CUT_OFF_MS)) throw new WorkspaceError("design-step-working");
    const later = steps.filter((s) => s.number > to && s.status === "done" && !s.undoneAt && s.before).reverse();
    if (later.length === 0) return [];
    await siteDrafts(tx, siteId, { lock: true });
    for (const step of later) await setSiteDrafts(tx, siteId, step.before!.pages);
    await addThemeVersion(tx as unknown as Db, actor, siteId, { customCss: later.at(-1)!.before!.customCss });
    await tx
      .update(designSteps)
      .set({ undoneAt: new Date() })
      .where(
        inArray(
          designSteps.id,
          later.map((s) => s.id),
        ),
      );
    return later.map((s) => s.number);
  });
  if (undone.length > 0) log.info("design.steps_undone", { designSessionId: session.id, to, undone: undone.length });
  // What was put back is checked like any step's change (#213).
  if (undone.length > 0 && options.check) await checkDesign(db, siteId, session.id, options.check);
  return undone.length;
}

/** Check the built Site again, such as after fixing what the last check found by hand (#213). */
export async function checkDesignAgain(db: Db, actor: Actor, siteId: string, sessionId: string, check: DesignCheckRun, options: { now?: Date } = {}) {
  const now = options.now ?? new Date();
  const { session } = await builtSession(db, actor, siteId, sessionId);
  // A step working now checks when it is done.
  const [working] = await db
    .select({ id: designSteps.id })
    .from(designSteps)
    .where(and(eq(designSteps.sessionId, session.id), eq(designSteps.status, "working"), gte(designSteps.createdAt, new Date(now.getTime() - STEP_CUT_OFF_MS))));
  if (working) throw new WorkspaceError("design-step-working");
  return checkDesign(db, siteId, session.id, check);
}

export type DesignStepSummary = {
  number: number;
  suggestion: string;
  fileNames: string[];
  aim: StoredAim | null;
  status: "working" | "asking" | "done" | "failed";
  reply: string | null;
  /** "refused": the model declined; "failed": no usable answer; "changed": the CSS was changed by hand meanwhile. */
  failure: "refused" | "failed" | "changed" | null;
  undone: boolean;
  createdAt: Date;
  createdBy: string | null;
  /** News posts the creator started as Drafts in this step, as they are titled now (#214). */
  newsPosts: { id: string; title: string }[];
  /** Artist profile text it proposed, and whether a person has answered (#214). */
  profileProposal: ProfileProposal | null;
  /** What the creator asked the Designer in this step (#300), and how each was answered. */
  asks: StepAsk[];
};

/** A Creator ask as the refining screen shows it. */
export type StepAsk = { id: string; number: number; kind: "question" | "file"; text: string; choices: string[]; open: boolean; answer: string | null; skipped: boolean; mediaId: string | null };

/** A built session's steps for the refining screen, oldest first, and how many used the creator. */
export async function designStepsFor(db: Db, actor: Actor, siteId: string, sessionId: string) {
  const { site, session, directions } = await builtSession(db, actor, siteId, sessionId);
  const rows = await db
    .select({ step: designSteps, createdBy: staff.name })
    .from(designSteps)
    .leftJoin(staff, eq(designSteps.createdBy, staff.id))
    .where(eq(designSteps.sessionId, session.id))
    .orderBy(asc(designSteps.number));
  const asks = await asksOfSteps(db, rows.map(({ step }) => step.id));
  const madeIds = rows.flatMap(({ step }) => step.newsPostIds);
  const made = madeIds.length
    ? await db.select({ id: newsPosts.id, title: newsPosts.title, draft: newsPosts.draft }).from(newsPosts).where(and(inArray(newsPosts.id, madeIds), eq(newsPosts.artistId, site.artistId)))
    : [];
  const steps: DesignStepSummary[] = rows.map(({ step, createdBy }) => ({
    number: step.number,
    suggestion: step.suggestion,
    fileNames: step.fileNames,
    aim: step.aim,
    status: step.status as DesignStepSummary["status"],
    reply: step.reply,
    failure: step.failure as DesignStepSummary["failure"],
    undone: step.undoneAt !== null,
    createdAt: step.createdAt,
    createdBy,
    // A post deleted since is left out.
    newsPosts: step.newsPostIds.flatMap((id) => made.filter((m) => m.id === id).map((m) => ({ id, title: m.draft?.title ?? m.title }))),
    profileProposal: step.profileProposal,
    asks: asks
      .filter((a) => a.stepId === step.id)
      .map((a) => ({ id: a.id, number: a.number, kind: a.kind, text: a.text, choices: a.choices, open: isOpen(a), answer: a.answer, skipped: a.skipped, mediaId: a.mediaId })),
  }));
  return {
    site,
    session,
    direction: directions.find((d) => d.id === session.builtDirectionId) ?? null,
    steps,
    /** The Site's steps used and left in the creator's 30 days, and whether steps are paused (#215). */
    allowance: await stepAllowance(db, siteId, new Date()),
  };
}

/**
 * Accept or decline the Artist profile text a step proposed (#214).
 * Accepting saves it, live on every Site at once, so only someone who may
 * edit the profile can; anyone refining the Site may decline it. Each
 * proposal is answered once; one from an undone step can't be accepted.
 */
export async function answerProfileProposal(db: Db, actor: Actor, siteId: string, sessionId: string, number: number, accept: boolean) {
  const { site, session } = await builtSession(db, actor, siteId, sessionId);
  await db.transaction(async (tx) => {
    const [step] = await tx
      .select()
      .from(designSteps)
      .where(and(eq(designSteps.sessionId, session.id), eq(designSteps.number, Number.isInteger(number) ? number : -1)))
      .for("update");
    const proposal = step?.profileProposal;
    if (!step || !proposal) throw new WorkspaceError("design-not-found");
    if (proposal.answer) throw new WorkspaceError("profile-proposal-answered");
    if (accept && step.undoneAt) throw new WorkspaceError("profile-proposal-undone");
    if (accept) {
      const given = { shortBio: proposal.shortBio ?? undefined, longBio: proposal.longBio ?? undefined, genre: proposal.genre ?? undefined };
      await saveArtistProfileText(tx as unknown as Db, actor, site.artistId, given);
    }
    await tx
      .update(designSteps)
      .set({ profileProposal: { ...proposal, answer: accept ? "accepted" : "declined", answeredBy: actor.id } })
      .where(eq(designSteps.id, step.id));
  });
  log.info("design.profile_answered", { designSessionId: session.id, number, answer: accept ? "accepted" : "declined" });
}
