import { and, count, desc, eq, gte } from "drizzle-orm";
import type { Actor } from "../admin/permissions";
import { isUuid } from "../admin/uuid";
import { WORKSPACE_ERROR_MESSAGES, WorkspaceError } from "../admin/workspace-error";
import { componentRegistry } from "../components/registry";
import type { Db } from "../db/client";
import { designSessions, staff, type FirstDesign } from "../db/schema";
import { log } from "../observability/log";
import { PREVIEW_LINK_LIFETIME_MS, siteForDesign } from "../page-builder/page-builder";
import { hashToken, newToken } from "../security/tokens";
import { PAGE_HOOK_SELECTORS } from "../sites/page-hooks";
import { BASE_TEMPLATES, findBaseTemplate } from "../templates/base-templates";
import { checkCustomCss, CUSTOM_CSS_MAX_LENGTH } from "../themes/custom-css";
import { FONT_LIBRARY } from "../themes/fonts";
import { CSS_ERROR_CODES } from "../themes/themes";
import { anthropicDesignModel } from "./anthropic-design-model";
import { chosenDesignModel, costEstimateUsd, type DesignModel, type DesignModelAnswer, type FirstDesignRequest } from "./design-model";
import { designCustomCss } from "./design-preview";
import { standInDesignModel } from "./stand-in-design-model";

/**
 * The AI site creator's Design sessions (CONTEXT.md: Design session). This
 * first slice (#207) takes a text Design brief and asks the model for one
 * design: a Base template, and the Site's whole look as CSS for it (ADR
 * 0011). Nothing is applied to the Site: a private preview link shows the
 * design with Sample content. Only those who may design the Site may use it.
 */

export const DESIGN_BRIEF_MAX_LENGTH = 4000;
/**
 * Briefs a Site may send in a day: a safety cap on the model bill (ADR 0010)
 * until the creator's charge and fair-use allowance (#215) replace it.
 */
export const DESIGN_BRIEFS_PER_DAY = 5;

/** The creator's model from the environment, or null when AI is not set up (src/ai/design-model.ts). */
export function configuredDesignModel(env: Record<string, string | undefined> = process.env): DesignModel | null {
  const chosen = chosenDesignModel(env);
  if (!chosen) return null;
  return chosen.kind === "stand-in" ? standInDesignModel() : anthropicDesignModel(chosen.model);
}

/** The published class names and page hooks, one a line, as the Theme screen lists them. */
export function classNameReference() {
  return [
    ...PAGE_HOOK_SELECTORS.map((hook) => `${hook.selector}: ${hook.description}`),
    ".bc-button: Any button or button-style link",
    ...componentRegistry.all().flatMap((definition) => definition.classNames.map((entry) => `${entry.selector}: ${definition.name}: ${entry.description}`)),
  ].join("\n");
}

/** Fonts Band CMS downloads for a Site when its CSS names them (src/themes/tokens.ts fontsNamedIn). */
const DOWNLOADED_FONTS = FONT_LIBRARY.filter((font) => !font.installed).map((font) => font.family);

/** Check the model's answer as a Site's custom CSS is checked; what was wrong is said in words the model can act on. */
function checkFirstDesign(answer: FirstDesign): { ok: true; design: FirstDesign } | { ok: false; problem: string } {
  const template = findBaseTemplate(answer.templateId);
  if (!template) return { ok: false, problem: `"${answer.templateId}" is not a Base template id. Use one of: ${BASE_TEMPLATES.map((t) => t.id).join(", ")}.` };
  const checked = checkCustomCss(answer.css);
  if (!checked.ok) {
    const line = checked.line === undefined ? "" : ` (near line ${checked.line})`;
    return { ok: false, problem: `${WORKSPACE_ERROR_MESSAGES[CSS_ERROR_CODES[checked.reason]]}${line}` };
  }
  if (designCustomCss(template.theme.customCss, checked.css).length > CUSTOM_CSS_MAX_LENGTH) {
    return { ok: false, problem: `With the template's own CSS, the CSS must be ${CUSTOM_CSS_MAX_LENGTH - template.theme.customCss.length - 2} characters or fewer.` };
  }
  return { ok: true, design: { templateId: template.id, css: checked.css, summary: answer.summary.trim().slice(0, 2000) } };
}

/** Ask the model, logging what the call used and cost under the Design session. */
async function askLogged<T>(designSessionId: string, model: DesignModel, call: () => Promise<DesignModelAnswer<T>>) {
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
  return answer;
}

/**
 * Start a Design session from a text Design brief and ask the model for a
 * first design. An answer that fails the CSS checks is sent back once with
 * what was wrong. Returns the session's id; whether a design came back is on
 * the session (`design`, or `failure`).
 */
export async function startDesignSession(db: Db, actor: Actor, siteId: string, input: { brief: string }, model: DesignModel | null) {
  const site = await siteForDesign(db, actor, siteId);
  if (!model) throw new WorkspaceError("ai-not-set-up");
  const brief = input.brief.trim();
  if (!brief) throw new WorkspaceError("brief-missing", "brief");
  if (brief.length > DESIGN_BRIEF_MAX_LENGTH) throw new WorkspaceError("brief-too-long", "brief");

  const since = new Date(Date.now() - 24 * 3600_000);
  const [{ sent }] = await db.select({ sent: count() }).from(designSessions).where(and(eq(designSessions.siteId, siteId), gte(designSessions.createdAt, since)));
  if (sent >= DESIGN_BRIEFS_PER_DAY) throw new WorkspaceError("design-briefs-used-up");

  const [session] = await db.insert(designSessions).values({ siteId, createdBy: actor.id, brief }).returning({ id: designSessions.id });
  log.info("design.session_started", { designSessionId: session.id, artistId: site.artistId, siteId, model: model.name });

  const request: FirstDesignRequest = {
    artistName: site.artistName,
    siteName: site.name,
    brief,
    templates: BASE_TEMPLATES.map(({ id, name, description }) => ({ id, name, description })),
    classNames: classNameReference(),
    fonts: DOWNLOADED_FONTS,
  };
  try {
    await makeFirstDesign(db, session.id, model, request);
  } catch (error) {
    // Whatever went wrong, the session says so rather than looking unfinished.
    await db.update(designSessions).set({ failure: "failed" }).where(eq(designSessions.id, session.id));
    throw error;
  }
  return session.id;
}

async function makeFirstDesign(db: Db, sessionId: string, model: DesignModel, request: FirstDesignRequest) {
  const session = { id: sessionId };
  let answer = await askLogged(session.id, model, () => model.firstDesign(request));
  let checked = answer.ok ? checkFirstDesign(answer.answer) : null;
  if (answer.ok && checked && !checked.ok) {
    log.info("design.answer_refused", { designSessionId: session.id, problem: checked.problem });
    const retry = { answer: answer.answer, problem: checked.problem };
    answer = await askLogged(session.id, model, () => model.firstDesign({ ...request, retry }));
    checked = answer.ok ? checkFirstDesign(answer.answer) : null;
  }

  if (checked?.ok) {
    await db.update(designSessions).set({ design: checked.design }).where(eq(designSessions.id, session.id));
    log.info("design.first_design_made", { designSessionId: session.id, templateId: checked.design.templateId, cssLength: checked.design.css.length });
  } else {
    const failure = !answer.ok && answer.reason === "refused" ? "refused" : "failed";
    await db.update(designSessions).set({ failure }).where(eq(designSessions.id, session.id));
    log.warn("design.first_design_failed", { designSessionId: session.id, failure });
  }
}

export type DesignSessionSummary = {
  id: string;
  brief: string;
  design: FirstDesign | null;
  templateName: string | null;
  failure: "refused" | "failed" | null;
  createdAt: Date;
  createdBy: string | null;
};

/** A Site's Design sessions for its Designers, newest first. */
export async function designSessionsFor(db: Db, actor: Actor, siteId: string, options: { limit?: number } = {}) {
  const site = await siteForDesign(db, actor, siteId);
  const rows = await db
    .select({
      id: designSessions.id,
      brief: designSessions.brief,
      design: designSessions.design,
      failure: designSessions.failure,
      createdAt: designSessions.createdAt,
      createdBy: staff.name,
    })
    .from(designSessions)
    .leftJoin(staff, eq(designSessions.createdBy, staff.id))
    .where(eq(designSessions.siteId, siteId))
    .orderBy(desc(designSessions.createdAt), desc(designSessions.id))
    .limit(options.limit ?? 10);
  const sessions: DesignSessionSummary[] = rows.map((row) => ({
    ...row,
    templateName: row.design ? (findBaseTemplate(row.design.templateId)?.name ?? null) : null,
    failure: row.failure === "refused" || row.failure === "failed" ? row.failure : null,
  }));
  return { site, sessions };
}

/** A new private link to a session's design, replacing its last one. */
export async function createDesignPreviewLink(db: Db, actor: Actor, siteId: string, sessionId: string, options: { now?: Date } = {}) {
  const site = await siteForDesign(db, actor, siteId);
  if (!isUuid(sessionId)) throw new WorkspaceError("design-not-found");
  const now = options.now ?? new Date();
  const token = newToken();
  const [updated] = await db
    .update(designSessions)
    .set({ previewTokenHash: hashToken(token), previewExpiresAt: new Date(now.getTime() + PREVIEW_LINK_LIFETIME_MS) })
    .where(and(eq(designSessions.id, sessionId), eq(designSessions.siteId, siteId)))
    .returning({ design: designSessions.design });
  if (!updated?.design) throw new WorkspaceError("design-not-found");
  log.info("design.preview_link_created", { designSessionId: sessionId, siteId });
  return { token, subdomain: site.subdomain };
}
