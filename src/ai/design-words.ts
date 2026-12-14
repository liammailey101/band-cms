import { desc, eq } from "drizzle-orm";
import { WORKSPACE_ERROR_MESSAGES } from "../admin/workspace-error";
import { textFromBlocks } from "../components/rich-text-format";
import type { RichTextBlock } from "../components/rich-text";
import { profileTextFromInput } from "../content/artist-profile";
import { newsFieldsFromInput } from "../content/news";
import type { Db } from "../db/client";
import { artistProfiles, newsPosts, type NewsPostDraft } from "../db/schema";
import { NEWS_IDEAS_MAX } from "./design-instructions";
import type { ArtistWords, ProfileIdea, StepAnswer } from "./design-model";

/**
 * The Artist's words in a Design step (#214): what the creator is shown of
 * them, and the News posts and profile text it writes, checked as the
 * admin's own forms check them. New News posts start as Drafts; existing
 * Content is never changed; profile text waits for a person to accept it.
 */

/** News titles shown to the creator, newest first. */
const NEWS_TITLES_SHOWN = 30;

/** The Artist's profile text and News titles, for the creator to read. */
export async function artistWordsOf(db: Db, artistId: string): Promise<ArtistWords> {
  const [profile] = await db.select({ shortBio: artistProfiles.shortBio, longBio: artistProfiles.longBio, genre: artistProfiles.genre }).from(artistProfiles).where(eq(artistProfiles.artistId, artistId));
  const posts = await db
    .select({ title: newsPosts.title, draft: newsPosts.draft })
    .from(newsPosts)
    .where(eq(newsPosts.artistId, artistId))
    .orderBy(desc(newsPosts.createdAt))
    .limit(NEWS_TITLES_SHOWN);
  return {
    shortBio: profile?.shortBio ?? "",
    longBio: profile ? textFromBlocks(profile.longBio as RichTextBlock[]) : "",
    genre: profile?.genre ?? "",
    newsTitles: posts.map((p) => p.draft?.title ?? p.title),
  };
}

/** The words of an answer, checked: News posts ready to start as Drafts, and the profile proposal (null if none). */
export type CheckedWords = { news: NewsPostDraft[]; profile: ProfileIdea | null };

function problemOf(error: unknown) {
  if (error && typeof error === "object" && "problems" in error && Array.isArray(error.problems)) return error.problems.map((p: { message: string }) => p.message).join(" ");
  if (error && typeof error === "object" && "code" in error && typeof error.code === "string" && error.code in WORKSPACE_ERROR_MESSAGES) return WORKSPACE_ERROR_MESSAGES[error.code as keyof typeof WORKSPACE_ERROR_MESSAGES];
  return "it is not valid.";
}

/** Check the News posts and profile text in a step's answer; what is wrong is said in words the model can act on. */
export async function checkWords(db: Db, artistId: string, answer: StepAnswer): Promise<{ ok: true; words: CheckedWords } | { ok: false; problem: string }> {
  const ideas = answer.newsDrafts ?? [];
  const problems: string[] = [];
  if (ideas.length > NEWS_IDEAS_MAX) problems.push(`Write at most ${NEWS_IDEAS_MAX} News posts in one step.`);
  const news: NewsPostDraft[] = [];
  for (const [i, idea] of ideas.slice(0, NEWS_IDEAS_MAX).entries()) {
    try {
      news.push(await newsFieldsFromInput(db, artistId, { title: idea.title, slug: "", summary: idea.summary, body: idea.body, coverImage: "", tags: "", author: "" }));
    } catch (error) {
      problems.push(`News post ${i + 1} ("${idea.title.slice(0, 80)}"): ${problemOf(error)}`);
    }
  }
  const proposed = answer.profileProposal ?? null;
  let profile: ProfileIdea | null = null;
  if (proposed && (proposed.shortBio !== null || proposed.longBio !== null || proposed.genre !== null)) {
    try {
      profileTextFromInput({ shortBio: proposed.shortBio ?? undefined, longBio: proposed.longBio ?? undefined, genre: proposed.genre ?? undefined });
      profile = { shortBio: proposed.shortBio?.trim() ?? null, longBio: proposed.longBio ?? null, genre: proposed.genre?.trim() ?? null };
    } catch (error) {
      problems.push(`The profile proposal: ${problemOf(error)}`);
    }
  }
  if (problems.length > 0) return { ok: false, problem: problems.join(" ") };
  return { ok: true, words: { news, profile } };
}
