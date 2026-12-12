import { tagNamesFrom, type TagInput } from "../media/media-tags";
import { field } from "./request-context";

/** The tags a media form sent: from the tag field's `tags` (comma separated) and its `createSimilar` box. */
export function tagInputFrom(form: FormData): TagInput {
  return { names: tagNamesFrom(form.getAll("tags").map(String)), createSimilar: field(form, "createSimilar") === "on" };
}

/** After a "close to an existing tag" refusal, the typed name and the tag it is close to, from the refusal's detail. */
export function similarTagOf(query: { error?: string; detail?: string }) {
  if (query.error !== "tag-similar") return null;
  const [name, tag] = (query.detail ?? "").split("|");
  return name && tag ? { name, tag } : null;
}
