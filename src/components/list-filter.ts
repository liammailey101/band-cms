import { z } from "zod";
import type { SettingsField } from "./definition";

/**
 * Filtering shared by list Components: a list can show only the items with
 * one tag. Content types with tags (news now; galleries, releases later) read
 * it with `withTag` (src/content/filters.ts).
 */
export const tagFilterSchema = z.string().trim().toLowerCase().max(40);

/** The setting a list Component offers for it, named `tag`. */
export function tagFilterField(itemsName: string): SettingsField {
  return { name: "tag", label: `Only ${itemsName} tagged`, kind: "text", hint: "Optional: one tag, such as tour. Leave empty for every one." };
}
