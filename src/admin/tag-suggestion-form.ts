import type { TagChoice } from "../media/tag-suggestions";
import { tagNamesFrom } from "../media/media-tags";
import { isUuid } from "./uuid";

/**
 * The review screen's choices: each ticked item (`ids`) with its own tags (`tags:<id>`, comma
 * separated), its alt text (`alt:<id>`), and the tags typed for its whole group (`add:<group>`, the
 * group named by `group:<id>`).
 */
export function tagChoicesFrom(form: FormData): TagChoice[] {
  const text = (name: string) => {
    const value = form.get(name);
    return typeof value === "string" ? value : "";
  };
  const ids = [...new Set(form.getAll("ids").map(String).filter(isUuid))];
  return ids.map((id) => {
    const forGroup = text(`add:${text(`group:${id}`)}`);
    const altText = text(`alt:${id}`).trim();
    return { mediaId: id, tags: tagNamesFrom([text(`tags:${id}`), forGroup]), altText: altText || null };
  });
}
