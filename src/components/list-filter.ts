import { z } from "zod";
import { normaliseTag } from "../content/tags";
import type { SettingsField } from "./definition";

/**
 * Filtering shared by list Components: a list can show only the items with
 * one tag. Content types with tags (news now; galleries, releases later) read
 * it with `withTag` (src/content/filters.ts). It can also leave out the items
 * with any of a few tags (read with `withoutTags`), such as the posts that
 * have a Detail layout of their own.
 */
export const tagFilterSchema = z.string().max(40).transform(normaliseTag);

/** Tags to leave out, as typed: separated by commas. Settings saved before it existed leave nothing out. */
export const leaveOutTagsSchema = z.string().trim().toLowerCase().max(400).default("");

/** The tags a "leave out" setting names. */
export function leftOutTags(text: string): string[] {
  return [...new Set(text.split(",").map(normaliseTag).filter(Boolean))];
}

/** The setting a list Component offers for it, named `leaveOut`. */
export function leaveOutTagsField(itemsName: string): SettingsField {
  return { name: "leaveOut", label: `Leave out ${itemsName} tagged`, kind: "text", hint: "Optional: tags separated by commas, such as live reviews, club." };
}

/** The setting a list Component offers for it, named `tag`. */
export function tagFilterField(itemsName: string): SettingsField {
  return { name: "tag", label: `Only ${itemsName} tagged`, kind: "text", hint: "Optional: one tag, such as tour. Leave empty for every one." };
}
