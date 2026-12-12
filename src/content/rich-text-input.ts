import { WorkspaceError } from "../admin/workspace-error";
import { richTextBlocksSchema, type RichTextBlock } from "../components/rich-text";
import { blocksFromText, textsOf } from "../components/rich-text-format";
import { refusedHrefs } from "../components/rich-text-links";

/** Rich text typed into a Content form (a News post's body, a Release's story, a bio), checked: links first, then length. Links are checked on save only, so stored text from before links existed still shows. */
export function richTextFromInput(text: string, field: string): RichTextBlock[] {
  const blocks = blocksFromText(text);
  if (blocks.some((block) => textsOf(block).some((text) => refusedHrefs(text).length > 0))) throw new WorkspaceError("rich-text-link-invalid", field);
  const parsed = richTextBlocksSchema.safeParse(blocks);
  if (!parsed.success) throw new WorkspaceError("body-too-long", field);
  return parsed.data;
}
