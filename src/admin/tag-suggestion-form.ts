import type { TagChoice } from "../media/tag-suggestions";
import { tagNamesFrom } from "../media/media-tags";
import { isUuid } from "./uuid";

/** The Suggested tags form's field names, shared by the screen and the route that reads it. */
export const SUGGESTION_FIELDS = {
  /** Ticked items (a tick box per item). */
  ids: "ids",
  /** One item's tags, comma separated. */
  tags: (mediaId: string) => `tags:${mediaId}`,
  /** One item's alt text. */
  alt: (mediaId: string) => `alt:${mediaId}`,
  /** The group an item is shown in. */
  group: (mediaId: string) => `group:${mediaId}`,
  /** Tags to add to every ticked item of a group. */
  add: (group: string) => `add:${group}`,
  /** Tags to take off every ticked item of a group. */
  remove: (group: string) => `remove:${group}`,
  /** A group's "leave out this whole group" box. */
  skip: (group: string) => `skip:${group}`,
};

/** The review screen's choices: each ticked item, outside any left-out group, with its own tags, its group's added tags less its group's removed ones, and its alt text. */
export function tagChoicesFrom(form: FormData): TagChoice[] {
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  const ids = [...new Set(form.getAll(SUGGESTION_FIELDS.ids).map(String).filter(isUuid))];
  return ids.flatMap((id) => {
    const group = text(SUGGESTION_FIELDS.group(id));
    if (group && text(SUGGESTION_FIELDS.skip(group)) === "on") return [];
    const removed = new Set(tagNamesFrom([text(SUGGESTION_FIELDS.remove(group))]));
    const tags = tagNamesFrom([text(SUGGESTION_FIELDS.tags(id)), text(SUGGESTION_FIELDS.add(group))]).filter((tag) => !removed.has(tag));
    const altText = text(SUGGESTION_FIELDS.alt(id)).trim();
    return [{ mediaId: id, tags, altText: altText || null }];
  });
}
