import type { DirectionLook, InspirationTag } from "../db/schema";
import type { Aim } from "./design-aim";

/**
 * The one way the AI site creator reaches a model (ADR 0010). Everything
 * else (the brief, checking the answers, storing them) is the creator's own,
 * so another model or provider replaces only an implementation of this.
 */
export interface DesignModel {
  /** The model's name, for the log (such as "claude-fable-5-2", or "stand-in"). */
  readonly name: string;
  /** Three different Design directions for a brief. */
  directions(request: DirectionsRequest): Promise<DesignModelAnswer<DirectionLook[]>>;
  /** One new direction mixing those offered, as the Designer asked. */
  mix(request: MixRequest): Promise<DesignModelAnswer<DirectionLook>>;
  /** One refining step on a built Site, as the Designer suggested. */
  refine(request: RefineRequest): Promise<DesignModelAnswer<StepAnswer>>;
  /** Design questions for a New Site wizard's brief (#294): the core topics the brief leaves open, with answers tailored to it, and a few of its own. */
  questions(request: QuestionsRequest): Promise<DesignModelAnswer<QuestionsAnswer>>;
  /** Design directions on wireframes for a New Site wizard (#295): three, or one matching the Artist's own site. */
  wizardDirections(request: WizardDirectionsRequest): Promise<DesignModelAnswer<WizardDirectionsAnswer>>;
  /** One new wizard direction mixing those offered, as the Designer asked (#295). */
  wizardMix(request: WizardMixRequest): Promise<DesignModelAnswer<WireframeLook>>;
}

/**
 * A Design direction on wireframes (#295, ADR 0014): a Site wireframe, a
 * Page wireframe for each kind of Page asked for, and the Site's whole look
 * as CSS, with a short name and a line on why it fits the brief.
 */
export type WireframeLook = { name: string; why: string; siteWireframe: string; pages: { kind: string; wireframe: string }[]; css: string };

/** A wizard's directions, or instead (#300) up to CREATOR_ASKS_MAX Creator asks to answer first. */
export type WizardDirectionsAnswer = { directions: WireframeLook[]; asks?: AskIdea[] };

/** What every wizard design request carries: the wizard's answers, and the wireframes and class names a design may use. */
export type WizardDesignContext = Pick<DesignContext, "artistName" | "brief" | "images" | "references" | "classNames" | "fonts"> & {
  genre: string;
  /** What the Site is for, in words. */
  purpose: string;
  /** The features ticked, in words. */
  features: string[];
  /** The Designer's answers to the design questions, in words (none when matching the Artist's own site). */
  answers: string[];
  /** The Designer's answers to the creator's asks in this wizard (#300). */
  asked: AskAnswered[];
  siteWireframes: { id: string; name: string; description: string; suits: string }[];
  /** Each kind of Page the Site will have, with the Page wireframes it may use. */
  pageKinds: { kind: string; title: string; wireframes: { id: string; name: string; description: string }[] }[];
  /** Match the Artist's own site, marked among the sites: one faithful direction. */
  matchOwnSite: boolean;
};

export type WizardDirectionsRequest = WizardDesignContext & {
  /** How many directions to give: three, or one when matching the Artist's own site. */
  count: number;
  /** Whether the creator may ask the Designer first (#300): only before the wizard's first asks. */
  mayAsk: boolean;
  /** Directions offered before, for a new set to differ from. */
  earlier: WireframeLook[];
  retry?: Retry<WireframeLook[]>;
};

export type WizardMixRequest = WizardDesignContext & {
  offered: (WireframeLook & { number: number })[];
  instruction: string;
  retry?: Retry<WireframeLook>;
};

/** What the creator is asked design questions from: the wizard's answers so far. */
export type QuestionsRequest = Pick<DesignContext, "artistName" | "brief" | "images" | "references"> & {
  genre: string;
  /** What the Site is for, in words. */
  purpose: string;
  /** The features ticked, in words. */
  features: string[];
  /** Library fonts a type answer may show, by family name. */
  fonts: string[];
};

/** A picture for an answer, as the model gives it (checked before use). */
export type ModelQuestionPicture = { kind: "palette" | "type" | "none"; colours: string[]; font: string };

/** The model's design questions: which core topics the brief already answers, and the questions to ask. */
export type QuestionsAnswer = {
  answeredByBrief: string[];
  questions: { topic: string; question: string; answers: { label: string; picture: ModelQuestionPicture }[] }[];
};

/** What every request to the creator's model carries: the brief, and what a design may use. */
export type DesignContext = {
  /** Who the Site is for, for the model's words to fit. */
  artistName: string;
  siteName: string;
  /** The Designer's Design brief, as typed. */
  brief: string;
  /** The Base templates it may start from. */
  templates: { id: string; name: string; description: string }[];
  /** The published class names CSS may target (docs/site-css.md), one a line with what each styles. */
  classNames: string;
  /** Library fonts the CSS may name in font-family; any other family falls back to the visitor's own fonts. */
  fonts: string[];
  /** Images in the brief, with the Designer's notes; those with a media id may be placed on the Site. */
  images: BriefImage[];
  /** Reference sites: websites the Designer likes, as screenshots with their notes. Inspiration only. */
  references: ReferenceSite[];
};

/**
 * An image in a Design brief: the picture, the Designer's note and tags on
 * what to take from it, and a media id only on briefs from before #293,
 * when an image could be ticked "use on the Site" (null: inspiration only).
 */
export type BriefImage = {
  number: number;
  name: string;
  note: string;
  tags: readonly InspirationTag[];
  mediaType: "image/png" | "image/jpeg" | "image/webp" | "image/gif";
  base64: string;
  mediaId: string | null;
};

/** A reference site in a Design brief: its address, the Designer's note, and its screenshots (captured at desktop and phone widths, or uploaded). */
export type ReferenceSite = {
  number: number;
  url: string;
  note: string;
  tags: readonly InspirationTag[];
  /** The Artist's own current site, which the Designer confirmed they own: match its look closely. */
  ownSite: boolean;
  shots: { view: "desktop" | "phone" | "upload"; mediaType: BriefImage["mediaType"]; base64: string }[];
};

/** Every picture in the brief, in the order the model is shown them: brief images, then reference sites' screenshots. */
export function briefPictures(context: Pick<DesignContext, "images" | "references">): { mediaType: BriefImage["mediaType"]; base64: string }[] {
  return [...context.images, ...context.references.flatMap((site) => site.shots)];
}

/** Set when the last answer was refused by the creator's checks: what was wrong, for the model to fix. */
export type Retry<T> = { answer: T; problem: string };

export type DirectionsRequest = DesignContext & { retry?: Retry<DirectionLook[]> };

export type MixRequest = DesignContext & {
  /** The directions offered so far, by number. */
  offered: (DirectionLook & { number: number })[];
  /** What the Designer asked for, such as "the fonts of 2 with the colours of 1". */
  instruction: string;
  retry?: Retry<DirectionLook>;
};

/** A Component on a Page as the creator sees it: its settings and where it sits. */
export type StepComponent = { id: string; type: string; props: Record<string, unknown>; parent?: string; slot?: number };

/** The Artist's words the creator can see (#214): its profile text, and the titles of its News posts (live or Draft), newest first. */
export type ArtistWords = { shortBio: string; longBio: string; genre: string; newsTitles: string[] };

/** The Site as its Drafts hold it now, hand edits included: every Page (Draft, or live where there is none), the custom CSS, and the Artist's words. */
export type SiteState = { customCss: string; pages: { path: string; title: string; components: StepComponent[] }[]; artist?: ArtistWords };

/** A picture the Designer sent with a suggestion, for the model to look at. */
export type StepPicture = { name: string; mediaType: "image/png" | "image/jpeg" | "image/webp" | "image/gif"; base64: string };

export type RefineRequest = DesignContext & {
  site: SiteState;
  /** The steps so far in this session, oldest first. */
  earlier: { suggestion: string; reply: string }[];
  /** What the Designer asks for now. */
  suggestion: string;
  pictures: StepPicture[];
  /** The part of a Page the Designer aimed this suggestion at, if any. */
  aim: Aim | null;
  /** Whether the step may start News posts as Drafts: only for those who may add Content, never a Designer (LL, Dec 14). */
  mayWriteNews: boolean;
  /** Whether the step may still ask the Designer (#300): not once its asks are answered. */
  mayAsk: boolean;
  /** The Designer's answers to this step's asks, once given. */
  answers: AskAnswered[];
  retry?: Retry<StepAnswer>;
};

/** A News post the creator writes, to start as a Draft (#214). `body` as typed: paragraphs separated by blank lines, "## " for headings. */
export type NewsIdea = { title: string; summary: string; body: string };

/** Artist profile text the creator proposes (#214); null leaves a field as it is. */
export type ProfileIdea = { shortBio: string | null; longBio: string | null; genre: string | null };

/**
 * What one step changes: the Site's whole custom CSS (as it should be after
 * the step), settings of Components already on Pages (props as JSON, only the
 * settings to change), and a reply telling the Designer what changed. It may
 * also write new News posts (started as Drafts, never changing existing
 * ones) and propose Artist profile text for a person to accept (#214).
 */
export type StepAnswer = {
  reply: string;
  css: string;
  componentChanges: { path: string; componentId: string; props: string }[];
  newsDrafts?: NewsIdea[];
  profileProposal?: ProfileIdea | null;
  /** Creator asks (#300): instead of changing anything yet, a question or a file the step needs from the Designer, at most CREATOR_ASKS_MAX. */
  asks?: AskIdea[];
};

/** At most this many Creator asks in one step (CONTEXT.md: Creator ask). */
export const CREATOR_ASKS_MAX = 2;

/**
 * A Creator ask as the model puts it: a question, with a few short answers to
 * pick from (or none, for a short typed answer), or a request for a file,
 * saying exactly what it is for and how big, such as "a wide landscape band
 * photo at least 2,000 pixels across for the home banner".
 */
export type AskIdea = { kind: "question"; text: string; choices: string[] } | { kind: "file"; text: string; choices?: never };

/** How the Designer answered a Creator ask, in words for the model: their answer, "you choose", or the file they sent. */
export type AskAnswered = { asked: string; answer: string };

/** Tokens a model call used, for the log and the cost estimate. */
export type ModelUsage = { model: string; inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number };

export type DesignModelAnswer<T> =
  | { ok: true; answer: T; usage: ModelUsage }
  /** "refused": the model declined the brief; "failed": the request failed or the answer could not be read. */
  | { ok: false; reason: "refused" | "failed"; usage: ModelUsage | null };

/** US dollars per million tokens: input, output, cache read, cache write (5 minutes). From Anthropic's price list, Dec 2026. */
const PRICES: Record<string, [number, number, number, number]> = {
  "claude-fable-5-2": [8, 40, 0.2, 10],
  "claude-opus-5-5": [4, 20, 0.2, 5],
  "claude-sonnet-5-5": [2, 10, 0.1, 2.5],
  "claude-haiku-5-5": [0.1, 0.5, 0.01, 0.125],
};

/** What a call cost in US dollars, as far as the price list knows the model (null when it does not; 0 for the stand-in). */
export function costEstimateUsd(usage: ModelUsage): number | null {
  if (usage.model === STAND_IN) return 0;
  const prices = PRICES[usage.model];
  if (!prices) return null;
  const [input, output, cacheRead, cacheWrite] = prices;
  const dollars = (usage.inputTokens * input + usage.outputTokens * output + usage.cacheReadTokens * cacheRead + usage.cacheWriteTokens * cacheWrite) / 1_000_000;
  return Math.round(dollars * 10_000) / 10_000;
}

/** The model in production (ADR 0010). */
export const PRODUCTION_MODEL = "claude-fable-5-2";
/** The cheap model local trials use unless AI_DESIGN_MODEL names another (ADR 0010). */
export const LOCAL_TRIAL_MODEL = "claude-haiku-5-5";
/** The recorded stand-in's name, as AI_DESIGN_MODEL takes it. */
export const STAND_IN = "stand-in";

/**
 * Which model the creator uses, from the environment: AI_DESIGN_MODEL names
 * one (such as claude-fable-5-2 to judge design quality, or "stand-in" for
 * recorded answers and no key); unset means Claude Fable 5.2 in production
 * and Claude Haiku 5.5 anywhere else, so local trials stay cheap. A Claude model
 * needs ANTHROPIC_API_KEY: without it the creator is not set up (null).
 */
export function chosenDesignModel(env: Record<string, string | undefined> = process.env): { kind: "stand-in" } | { kind: "anthropic"; model: string } | null {
  const named = env.AI_DESIGN_MODEL?.trim() || (env.NODE_ENV === "production" ? PRODUCTION_MODEL : LOCAL_TRIAL_MODEL);
  if (named === STAND_IN) return { kind: "stand-in" };
  if (!env.ANTHROPIC_API_KEY?.trim()) return null;
  return { kind: "anthropic", model: named };
}
