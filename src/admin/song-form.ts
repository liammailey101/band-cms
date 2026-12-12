import type { SettingsField } from "@/components/definition";
import { textFromBlocks } from "@/components/rich-text-format";
import { RICH_TEXT_HINT } from "@/components/rich-text-links";
import type { RichTextBlock } from "@/components/rich-text";
import type { SongDraftInput } from "@/content/songs";
import type { SongDraft } from "@/db/schema";
import { field } from "./request-context";

/** The Song form, built from the same fields as Component settings, so it gets the same labels, hints and error handling. */
export const SONG_FIELDS: SettingsField[] = [
  { name: "title", label: "Title", kind: "text", check: "title", count: "title", hint: "Release tracks of this title link to the Song, whatever their case or punctuation, and with or without a note in brackets at the end, such as (Live)." },
  { name: "writers", label: "Written by", kind: "text", check: "optionalName", count: "name", hint: "Optional, such as John O'Neill." },
  { name: "notes", label: "Notes", kind: "rich-text", hint: `Optional: the story of the song. ${RICH_TEXT_HINT}` },
  { name: "lyrics", label: "Lyrics", kind: "textarea", hint: "Optional. Lines are kept; leave an empty line between verses." },
  { name: "slug", label: "URL name", kind: "text", check: "slug", hint: "Lower-case letters, numbers and hyphens. Leave empty to make one from the title." },
];

/** A Song's saved values as the form shows them. */
export function songFormValues(draft: SongDraft | null): Record<string, string> {
  if (!draft) return {};
  return { title: draft.title, writers: draft.writers, notes: textFromBlocks(draft.notes as RichTextBlock[]), lyrics: draft.lyrics, slug: draft.slug };
}

/** The posted Song form, as the Song functions take it. */
export function songInput(form: FormData): SongDraftInput {
  return { title: field(form, "title"), slug: field(form, "slug"), writers: field(form, "writers"), notes: field(form, "notes"), lyrics: field(form, "lyrics") };
}
