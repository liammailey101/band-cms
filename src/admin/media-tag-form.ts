import { tagNamesFrom, type TagInput } from "../media/media-tags";
import { field } from "./request-context";

/** The tags a media form sent: from the tag field's `tags` (comma separated) and its `createSimilar` box. */
export function tagInputFrom(form: FormData): TagInput {
  return { names: tagNamesFrom(form.getAll("tags").map(String)), createSimilar: field(form, "createSimilar") === "on" };
}
